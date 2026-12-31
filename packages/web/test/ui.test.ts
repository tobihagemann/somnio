import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { WEB_ROOT } from './helpers/paths';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import * as THREE from 'three';
import { AppShell, FallenNotice, Overlays, ServicePanel, UPRIGHT_PHONE_QUERY, element, field } from '@/ui';
import { questStory, setLocale } from '@/i18n';
import { makeDebugAPI } from '@/debugApi';
import { ITEM_ICONS, WARDROBE_ICONS } from '@/ui/itemIcons';
import { NORTH_TURN } from '@/ui/mapPainter';
import { QuestLogList } from '@/ui/questLog';
import { HttpModelAssets } from '@/scene/modelAssets';
import { worldMovement } from '@/scene/cameraRig';
import { PRE_LOGIN_CARD, WORDMARK_BAND_INSET } from '@/splash/reel';
import { committedNPCNames, committedSectors } from '@/splash/sectors';
import { SoundEngine } from '@/audio/soundEngine';
import { DEFAULT_SOUND_SETTINGS, readSoundSettings, writeSoundSettings } from '@/audio/soundSettings';
import { readDisplaySettings, writeDisplaySettings } from '@/ui/displaySettings';
import type { RegistrationForm } from '@/client';
import { FINGER_HOLD_MS, HOLD_TO_STEER_MS, MAX_TICK_ELAPSED_MS, NO_PROGRESSION_MESSAGE, TAP_SLOP_PX } from '@/client';
import {
  MOVE_ALLOWANCE_SECONDS,
  NO_QUESTS,
  QUESTS,
  NO_STATS,
  QUEST_IDS,
  QUEST_OFFER_SECONDS,
  boardDay,
  boardTurnsAt,
  bountyIdOf,
  bundledSoundRegistry,
  clamp,
  distance,
  fullPools,
  gaitMetersPerSecond,
  headingFromVector,
  itemMessage,
  quest as questOf,
  seenGrid,
} from '@somnio/core';
import { SOMNIO_PROTOCOL_CONSTANTS, decodeSomnioMessage, encodeBase64, encodeSomnioMessage } from '@somnio/protocol';
import type { CharacterSummaryMessage, EntityMessage, ItemPiece, Posture, ProgressionMessage, Service, SomnioMessage, Spec } from '@somnio/protocol';
import type { Bounty, Chest, Inventory, ItemInstance, QuestId, QuestLog, Sector } from '@somnio/core';
import { canvasOf, entityStateOf } from './helpers/entityState';
import { recordCanvases } from './helpers/recordedCanvases';
import { fakeSocketFactory } from './helpers/fakeSocket';
import { FakeAudioContext, serveAudioPack } from './helpers/fakeAudio';
import type { FakeGainNode } from './helpers/fakeAudio';
import { experienceOf } from './helpers/questPay';
import { readOut } from './helpers/readOut';
import { expectSameElements } from './helpers/sameElements';
import { ownShell } from './helpers/shells';
import { tabTo } from './helpers/visibility';
import type { FakeSocket } from './helpers/fakeSocket';
import { interiorSector, outdoorSector } from '../../core/test/support/worldFixture.ts';
import { carrying, chestWith, inventoryFrame, item, setOf } from './helpers/inventory';
import { clientEntity, enterSpaceFrame, entityFrame, progressionFrame, sectorFrame } from './helpers/worldFixture';
import type { ChatLine, ClientEntity, ServiceCarrier, ShownChest } from '@/client';
import type { ServicePanelState } from '@/ui/servicePanel';
import { WorldScene } from '@/scene/worldScene';
import type { PressTarget } from '@/scene/worldScene';
import type * as Lands from '../../core/src/lands.ts';

/** Two lands of the year with keepers of their own, which the committed land table does not hold yet: Memor keeps the Barrow, and Libus the Fen beside it. */
const KEEPERS: Record<string, string> = { Barrow: 'npc:Graveyard/memor', Fen: 'npc:EdariaLibrary/libus' };

vi.mock('../../core/src/lands.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof Lands>()),
  keeperOf: (sector: string) => KEEPERS[sector],
}));

/**
 * The DOM layer, against `happy-dom`.
 *
 * WebGL is unavailable here, which is convenient rather than limiting: it exercises the same
 * no-WebGL path a real browser with a blocklisted driver takes, and everything the shell does that
 * is *not* rendering — the overlays, the panels, the host handlers, the notices — is fully driven.
 */

const chromePath = resolve(WEB_ROOT, 'src/ui/chrome.css');

function overlayCallbacks(): ConstructorParameters<typeof Overlays>[0] {
  return {
    onLogin: () => {},
    onRegister: () => {},
    onShowOverlay: () => {},
    onResume: () => {},
    onDismissOverlay: () => {},
    onCancelRegistration: () => {},
    onLeaveGame: () => {},
    onLogOut: () => {},
    onChooseCharacter: () => {},
    onPlay: () => {},
    onCreateCharacter: () => {},
    onCancelNewCharacter: () => {},
    onDeleteCharacter: () => {},
    onLogOutOtherBrowsers: () => {},
    onRetryConnection: () => {},
    onRetryLoading: () => {},
    onToggleFullscreen: () => {},
    offersFullscreen: true,
    soundSettings: () => ({ ...DEFAULT_SOUND_SETTINGS }),
    onSoundSettings: () => {},
    displaySettings: () => ({ smallMap: true }),
    onDisplaySettings: () => {},
    coarse: false,
  };
}

function joinedLines(count: number): ChatLine[] {
  return Array.from({ length: count }, (_, index) => ({ kind: 'joined', playerName: `Dreamer${index}` }));
}

/**
 * `happy-dom` lays nothing out, so the scrollback is given a browser's metrics. While a hidden
 * ancestor leaves it without a box, it measures nothing and takes no scroll, and once shown it is
 * back at its old offset.
 */
function laidOutScrollback(root: HTMLElement): HTMLElement {
  const scrollback = root.querySelector('.chat-scrollback') as HTMLElement;
  const boxHeight = 180;
  const rowHeight = 30;
  const boxed = () => scrollback.closest('.hidden') === null;
  const contentHeight = () => Math.max(boxHeight, scrollback.childElementCount * rowHeight);
  let offset = 0;
  Object.defineProperties(scrollback, {
    clientHeight: { get: () => (boxed() ? boxHeight : 0) },
    scrollHeight: { get: () => (boxed() ? contentHeight() : 0) },
    scrollTop: {
      get: () => (boxed() ? offset : 0),
      set: (value: number) => {
        if (boxed()) offset = clamp(value, 0, contentHeight() - boxHeight);
      },
    },
  });
  return scrollback;
}

/** What a carrier's panel's button says, the ✕ on its corner, which shows no text, by what it does. */
function serviceButtonLabel(node: Element): string {
  if (node.classList.contains('fantasy-close')) return 'Close';
  return (node.classList.contains('ware-price') ? node.getAttribute('aria-label') : node.textContent) ?? '';
}

describe('panel chrome metrics', () => {
  const css = readFileSync(chromePath, 'utf8');

  it('slices each frame of the kit, drawn at twice its size on the page, at twice the width it paints it', () => {
    const frames = [...css.matchAll(/border-image: url\('\/assets\/UI\/Kit\/([\w-]+)\.png'\) ([\d ]+?)(?: fill)? \/ ([\dpx ]+?) \//g)];
    expect(frames.map(([, name]) => name)).toEqual(['panel', 'panel-thin', 'panel-thin-raised', 'button', 'divider', 'banner']);
    for (const [, name, slice, width] of frames) {
      expect(slice!.split(' ').map(Number), name).toEqual(width!.split(' ').map((side) => 2 * parseInt(side, 10)));
    }
  });

  /** Phones play on a layout of their own, so a desktop's rules stay as they are. */
  it('gives a finger the play field, controls a finger can hit, and fields a phone does not zoom into', () => {
    const canvas = /\n#somnio-canvas\s*\{([^}]*)\}/.exec(css)?.[1];
    // Without it the browser takes a drag as a scroll and a pinch as a page zoom, and cancels the pointer.
    expect(canvas).toContain('touch-action: none');
    expect(canvas).toContain('-webkit-touch-callout: none');
    const hud = readFileSync(resolve(WEB_ROOT, 'src/ui/hud.css'), 'utf8');
    for (const dragged of ['hud-stick', 'hud-world-map__ground']) {
      expect(new RegExp(`\\n\\.${dragged} \\{([^}]*)\\}`).exec(hud)?.[1], dragged).toContain('touch-action: none');
    }
    const coarse = /\n@media \(pointer: coarse\) \{([\s\S]*?)\n\}/.exec(css)?.[1];
    // Under 16px, iOS zooms the page into the chat field a tap focuses.
    expect(/\n {2}\.fantasy-field\s*\{([^}]*)\}/.exec(coarse ?? '')?.[1]).toContain('font-size: 16px');
    expect(/\n {2}\.fantasy-button--compact\s*\{([^}]*)\}/.exec(coarse ?? '')?.[1]).toContain('min-height: 44px');
  });

  it('hides the stick, the actions, the quests, and the dreamers near while a phone types', () => {
    const hud = readFileSync(resolve(WEB_ROOT, 'src/ui/hud.css'), 'utf8');
    const hidden = /\n\.hud--typing > :is\(([^)]*)\) \{\s*visibility: hidden;\s*\}/.exec(hud)?.[1];
    expect(hidden?.split(', ')).toEqual(['.hud-stick', '.hud-thumb', '.hud-tracker', '.hud-nearby']);
  });

  /**
   * The wordmark band ends above the tallest card, so the wordmark keeps its place whichever card
   * shows. The reel frames its figures clear of the same card and band, so the stylesheet and the
   * reel must agree on its size.
   */
  it('holds the wordmark in a band above the tallest card', () => {
    expect(css).toContain(`--somnio-splash-card-half: ${PRE_LOGIN_CARD.height / 2}px`);
    expect(/\n\.overlay-card\s*\{([^}]*)\}/.exec(css)?.[1]).toContain(`width: min(${PRE_LOGIN_CARD.width}px,`);
    const band = /\n\.splash-wordmark\s*\{([^}]*)\}/.exec(css)?.[1];
    expect(band).toContain(`top: ${WORDMARK_BAND_INSET}px`);
    expect(band).toContain(`bottom: calc(50% + var(--somnio-splash-card-half) + ${WORDMARK_BAND_INSET}px)`);
    const wordmark = /\.splash-wordmark__image\s*\{([^}]*)\}/.exec(css)?.[1];
    expect(wordmark).toContain('width: min(440px, calc(100vw - 48px))');
    // The reel frames its figures clear of the card's column alone, which covers the wordmark only while it is no wider.
    expect(Number(/width: min\((\d+)px/.exec(wordmark ?? '')?.[1])).toBeLessThanOrEqual(PRE_LOGIN_CARD.width);
    // The two credential cards are narrower than the column, in which the plain card is the widest.
    expect(Number(/\n\.overlay-card--credentials\s*\{\s*width: min\((\d+)px/.exec(css)?.[1])).toBeLessThanOrEqual(PRE_LOGIN_CARD.width);
  });

  it("narrows the fallen notice to keep clear of the player's own frame", () => {
    const hud = readFileSync(resolve(WEB_ROOT, 'src/ui/hud.css'), 'utf8');
    expect(/\n\.hud-unit--self\s*\{([^}]*)\}/.exec(hud)?.[1]).toContain('width: var(--somnio-self-frame-width)');
    const notice = /\n\.fallen-notice\s*\{([^}]*)\}/.exec(hud)?.[1];
    expect(/--fallen-left: ([^;]*);/.exec(notice ?? '')?.[1]).toContain('var(--somnio-self-frame-width) * var(--hud-scale)');
    expect(/--fallen-width: ([^;]*);/.exec(notice ?? '')?.[1]).toContain('100% - var(--fallen-left) - var(--fallen-right)');
    // A mouse's clock is as wide as its column. A finger's notice clears the strip's icons (`hud.test.ts`).
    expect(/--fallen-right: ([^;]*);/.exec(notice ?? '')?.[1]).toContain('var(--hud-clock-room) * var(--hud-scale)');
    expect(/\n\.hud--fine \{([^}]*)\}/.exec(hud)?.[1]).toContain('--hud-clock-room: calc(var(--hud-column-width) + 8px);');
    // Without the floor the confirmation's buttons spill out of the plate in the narrowest windows.
    expect(notice).toContain('min-width: min-content');
  });
});

describe('the page head', () => {
  it('links the cloud-S favicon, its dark-sky variant, and the home-screen icon', () => {
    const html = readFileSync(resolve(WEB_ROOT, 'index.html'), 'utf8');
    const links = [...html.matchAll(/<link [^>]*>/g)].map((match) => match[0]);
    expect(links.find((link) => link.includes('somnio-icon-64.png'))).toContain('rel="icon"');
    expect(links.find((link) => link.includes('somnio-icon-64.png'))).not.toContain('media=');
    expect(links.find((link) => link.includes('somnio-icon-dark-64.png'))).toContain('media="(prefers-color-scheme: dark)"');
    expect(links.find((link) => link.includes('rel="apple-touch-icon"'))).toContain('href="/assets/Branding/somnio-icon-180.png"');
    for (const link of links.filter((each) => /rel="[^"]*icon"/.test(each))) expect(link).toContain('href="/assets/Branding/');
  });

  it("links the installed app's manifest, whose icons the pack is checked for and whose colors are the page's", () => {
    const html = readFileSync(resolve(WEB_ROOT, 'index.html'), 'utf8');
    const file = /<link rel="manifest" href="\/([^"]+)"/.exec(html)?.[1];
    const manifest = JSON.parse(readFileSync(resolve(WEB_ROOT, 'public', file!), 'utf8')) as {
      background_color: string;
      theme_color: string;
      icons: { src: string; sizes: string }[];
    };
    expect(manifest).toMatchObject({ display: 'standalone', orientation: 'landscape', start_url: '/' });

    const background = /\nhtml,\nbody \{[^}]*\n {2}background: ([^;]+);/.exec(readFileSync(chromePath, 'utf8'))?.[1];
    expect(background).toBeDefined();
    const themeColor = /<meta name="theme-color" content="([^"]+)"/.exec(html)?.[1];
    expect([manifest.background_color, manifest.theme_color, themeColor]).toEqual([background, background, background]);

    const icons = manifest.icons.map(({ src, sizes }) => [src, sizes]);
    expect(icons).toEqual(['192x192', '512x512'].map((sizes) => [`/assets/Branding/somnio-icon-${sizes.split('x')[0]}.png`, sizes]));
  });
});

describe('overlays', () => {
  it('presents exactly one overlay at a time', () => {
    const overlays = new Overlays(overlayCallbacks());

    overlays.present({ kind: 'gameMenu' });

    const visible = [...overlays.root.querySelectorAll('.overlay-scrim')].filter((node) => !node.classList.contains('hidden'));
    expect(visible).toHaveLength(1);
  });

  it('hides every overlay when none is presented', () => {
    const overlays = new Overlays(overlayCallbacks());
    overlays.present({ kind: 'login' });

    overlays.present(undefined);

    const visible = [...overlays.root.querySelectorAll('.overlay-scrim')].filter((node) => !node.classList.contains('hidden'));
    expect(visible).toHaveLength(0);
  });

  it('uses a real password input with autocomplete tokens', () => {
    const overlays = new Overlays(overlayCallbacks());

    const password = overlays.root.querySelector('input[type="password"]');
    // The whole reason the login form is DOM rather than drawn in WebGL: a password manager has to
    // be able to recognize and fill it.
    expect(password).not.toBeNull();
    expect(password?.getAttribute('autocomplete')).toBe('current-password');
    expect(overlays.loginEmail.getAttribute('autocomplete')).toBe('username');
    expect(overlays.loginEmail.type).toBe('email');
  });

  /** Sign Up's email is the username its `new-password` fields pair with, as the login card's is for its password. */
  it('asks for the email as the username on both credential forms', () => {
    const overlays = new Overlays(overlayCallbacks());

    const emails = [...overlays.root.querySelectorAll<HTMLInputElement>('input[type="email"]')];
    expect(emails.map((input) => input.getAttribute('autocomplete'))).toEqual(['username', 'username']);
  });

  /** The browser's own check refuses a non-ASCII local part and blocks the submit, so the forms' own check and its line are the only gate. */
  it('leaves the email to its own check on both credential forms', () => {
    const overlays = new Overlays(overlayCallbacks());

    const emails = [...overlays.root.querySelectorAll<HTMLInputElement>('input[type="email"]')];
    expect(emails.map((input) => input.form?.noValidate)).toEqual([true, true]);
  });

  /**
   * The login form's validation branches, as a table, so a branch such as the empty password cannot
   * go untested.
   *
   * `onLogin` not firing is the assertion that matters; the visible error is what distinguishes a
   * refusal from a silent no-op.
   */
  it.each([
    ['an empty email', { email: '', password: 'hunter22' }],
    // 14 four-byte emoji and the domain are 68 UTF-8 bytes but only 40 UTF-16 code units, so a
    // `.length` check against the 64-byte identifier cap would wave it through and the server would refuse it.
    ['an email past the byte cap', { email: `${'\u{1F600}'.repeat(14)}@example.com`, password: 'hunter22' }],
    ['an email that is only whitespace', { email: '   ', password: 'hunter22' }],
    ['an email that is not an address', { email: 'Tester', password: 'hunter22' }],
    ['an empty password', { email: 'tester@example.com', password: '' }],
    ['a password past the byte cap', { email: 'tester@example.com', password: '\u{1F600}'.repeat(64) }],
  ])('refuses to open a connection with %s', (_label, { email, password }) => {
    let attempts = 0;
    const overlays = new Overlays({ ...overlayCallbacks(), onLogin: () => (attempts += 1) });
    overlays.present({ kind: 'login' });
    overlays.loginEmail.value = email;
    (overlays.root.querySelector('input[type="password"]') as HTMLInputElement).value = password;

    overlays.root.querySelector('form')?.dispatchEvent(new Event('submit', { cancelable: true }));

    expect(attempts).toBe(0);
    expect(overlays.root.querySelector('.form-error')?.classList.contains('hidden')).toBe(false);
  });

  it('passes a valid login through with the remember-me flag', () => {
    const logins: { email: string; rememberMe: boolean }[] = [];
    const overlays = new Overlays({
      ...overlayCallbacks(),
      onLogin: (credentials) => logins.push(credentials),
    });
    overlays.present({ kind: 'login' });
    overlays.loginEmail.value = 'tester@example.com';
    const password = overlays.root.querySelector('input[type="password"]') as HTMLInputElement;
    password.value = 'hunter22';
    const remember = overlays.root.querySelector('input[type="checkbox"]') as HTMLInputElement;
    remember.checked = true;

    overlays.root.querySelector('form')?.dispatchEvent(new Event('submit', { cancelable: true }));

    expect(logins).toEqual([{ email: 'tester@example.com', password: 'hunter22', rememberMe: true }]);
  });

  it('words the version-skew message differently in each direction', () => {
    const overlays = new Overlays(overlayCallbacks());

    overlays.present({ kind: 'updateRequired', skew: 'clientOutdated' });
    const outdatedClient = overlays.root.textContent ?? '';
    overlays.present({ kind: 'updateRequired', skew: 'serverOutdated' });
    const outdatedServer = overlays.root.textContent ?? '';

    // Each direction against its own sentence, not merely against the other: asserting only that
    // the two differ holds with the arms swapped, which tells a player on an old client to wait for
    // a deploy that already finished, and a player mid-rollout to go and find an update that does
    // not exist. Those are the two wrong answers this branch exists to avoid.
    expect(outdatedClient).toContain('update your client');
    expect(outdatedServer).toContain('server is being updated');
    expect(outdatedClient).not.toContain('server is being updated');
    expect(outdatedServer).not.toContain('update your client');
  });

  it('offers no auto-update path', () => {
    const overlays = new Overlays(overlayCallbacks());

    // A browser client updates by reloading; a "Check for Updates..." button would do nothing.
    expect(overlays.root.textContent).not.toContain('Check for Updates');
  });

  it('names the titleless dialogs without giving them a visible heading', () => {
    const overlays = new Overlays(overlayCallbacks());

    // The accessible name has to survive anyway, because a DOM dialog has no window to borrow one from.
    const dialog = overlays.root.querySelector('[role="dialog"][aria-label="Somnio"]');
    expect(dialog).not.toBeNull();
    expect(dialog?.querySelector('.overlay-title')).toBeNull();
  });

  it('scrolls what a card holds inside its frame, so the banner over the frame is never cut off', () => {
    const overlays = new Overlays(overlayCallbacks());
    const options = overlays.root.querySelector('[aria-label="Options"]')!;
    expect([...options.children].map((node) => node.className)).toEqual(['overlay-title', 'fantasy-scroll']);
    expect(options.querySelector('.fantasy-scroll input[type="range"]')).not.toBeNull();
  });

  it('names the keys that do the same beside Mute and Fullscreen, to a reader too, and none to a finger', () => {
    const keys = (coarse: boolean) => {
      const options = new Overlays({ ...overlayCallbacks(), coarse }).root.querySelector('[aria-label="Options"]')!;
      const mute = options.querySelector('input[type="checkbox"]')!;
      const fullscreen = [...options.querySelectorAll('button')].find((node) => node.textContent.startsWith('Fullscreen'))!;
      return [mute.parentElement!, fullscreen].map((place, index) => [
        [...place.querySelectorAll('.key-caps > kbd')].map((key) => key.textContent),
        [mute, fullscreen][index]!.getAttribute('aria-description'),
      ]);
    };
    expect(keys(false)).toEqual([
      [['Shift', 'M'], 'Shift+M'],
      [['Alt', 'Enter'], 'Alt+Enter'],
    ]);
    expect(keys(true)).toEqual([
      [[], null],
      [[], null],
    ]);
  });

  it('credits everyone whose work is in the game, and names no version', () => {
    const about = new Overlays(overlayCallbacks()).root.querySelector('[aria-label="About Somnio"]')!;
    expect([...about.querySelectorAll('.about-credits > dd')].map((node) => node.textContent)).toEqual([
      'KayKit',
      'Imphenzia',
      'Versilian Studios',
      'Omnibus-Type',
      'Huerta Tipográfica',
    ]);
    expect(about.textContent).not.toMatch(/version/i);
  });

  it('carries the revival blurb resolved out of the catalog', () => {
    const overlays = new Overlays(overlayCallbacks());

    const blurb = overlays.root.querySelector('.about-blurb')?.textContent ?? '';
    // Asserting on the years rather than a sentence: they are the same in both catalog locales, so
    // this fails on a missing key (which renders as the bare key) without pinning the prose.
    expect(blurb).toContain('2003');
    expect(blurb).not.toBe('Thanks paragraph');
  });
});

describe('field helpers', () => {
  it('associates the label with its input', () => {
    const { row, input } = field('Email');

    const label = row.querySelector('label');
    expect(label?.getAttribute('for')).toBe(input.id);
    expect(input.id.length).toBeGreaterThan(0);
  });

  /**
   * Slugifying drops punctuation, so labels such as the login card's "Email" and Sign Up's
   * "Email:" collapse to the same slug. Sharing an id points both labels at the first input and
   * leaves the second field with no accessible name and no password-manager association at all.
   */
  it('gives labels that slugify identically their own ids', () => {
    const first = field('Email');
    const second = field('Email:');

    expect(first.input.id).not.toBe(second.input.id);
    expect(first.row.querySelector('label')?.getAttribute('for')).toBe(first.input.id);
    expect(second.row.querySelector('label')?.getAttribute('for')).toBe(second.input.id);
  });
});

/**
 * Stands in for the browser's `ResizeObserver`, which happy-dom stubs to report nothing, since the
 * shell sizes the world from what its root's observer reports.
 */
class ReportingResizeObserver {
  static readonly observing = new Set<ReportingResizeObserver>();
  private readonly callback: ResizeObserverCallback;

  constructor(callback: ResizeObserverCallback) {
    this.callback = callback;
  }

  observe(): void {
    ReportingResizeObserver.observing.add(this);
  }

  disconnect(): void {
    ReportingResizeObserver.observing.delete(this);
  }

  report(): void {
    this.callback([], this as unknown as ResizeObserver);
  }
}

beforeEach(() => {
  ReportingResizeObserver.observing.clear();
  vi.stubGlobal('ResizeObserver', ReportingResizeObserver);
});

/** Reports every observed element's size, as the browser does once the page is laid out. */
function reportSizes(): void {
  for (const observer of ReportingResizeObserver.observing) observer.report();
}

/**
 * Lays the window out at `width` x `height` and tells the page, as turning a phone does. It goes
 * through happy-dom's own viewport, which its media queries read. Redefining `innerWidth` on the
 * global reaches none of them.
 */
function layOut(width: number, height: number): void {
  (window as unknown as { happyDOM: { setViewport: (viewport: { width: number; height: number }) => void } }).happyDOM.setViewport({ width, height });
  reportSizes();
}

describe('the app shell in a host that cannot render', () => {
  let container: HTMLElement;

  beforeEach(() => {
    container = element('div');
    document.body.append(container);
  });

  afterEach(() => {
    container.remove();
  });

  it('shows the WebGL notice and never a blank canvas', () => {
    ownShell(new AppShell({ container, capabilities: { hasWebGL: false } }));

    const notice = container.querySelector('.blocking-notice:not(.hidden)');
    expect(notice).not.toBeNull();
    expect(notice?.textContent).toContain('WebGL');
    expect(container.querySelector('.splash-wordmark')?.classList.contains('hidden')).toBe(false);
  });

  it('shows only the WebGL notice on an upright phone, which turning would not help', () => {
    Object.defineProperty(window.navigator, 'maxTouchPoints', { value: 1, configurable: true });
    const { innerWidth, innerHeight } = window;
    layOut(390, 844);
    try {
      expect(window.matchMedia(UPRIGHT_PHONE_QUERY).matches).toBe(true);
      ownShell(new AppShell({ container, capabilities: { hasWebGL: false } }));

      const visible = [...container.querySelectorAll('.blocking-notice:not(.hidden)')];
      expect(visible).toHaveLength(1);
      expect(visible[0]?.textContent).toContain('WebGL');
    } finally {
      Object.defineProperty(window.navigator, 'maxTouchPoints', { value: 0, configurable: true });
      layOut(innerWidth, innerHeight);
    }
  });

  it('builds no scene when the host cannot render one', () => {
    const shell = ownShell(new AppShell({ container, capabilities: { hasWebGL: false } }));

    // The controller falls back to the no-op surface, so nothing downstream has to null-check.
    expect(shell.scene).toBeUndefined();
    expect(shell.controller.connectionState).toBe('disconnected');
  });
});

/**
 * Driven from the socket rather than from the controller, because that is where the gap was: the
 * controller re-presented the login overlay correctly on a rejected password and the DOM never
 * heard about it, so `presentedOverlay` assertions passed while the dialog stayed shut.
 */
describe('the login overlay across an authentication attempt', () => {
  let container: HTMLElement;

  beforeEach(() => {
    container = element('div');
    document.body.append(container);
  });

  afterEach(() => {
    container.remove();
  });

  function loginShell(): { shell: AppShell; socket: () => FakeSocket; dialogVisible: () => boolean } {
    const { factory, latest } = fakeSocketFactory();
    const shell = ownShell(
      new AppShell({
        container,
        capabilities: { hasWebGL: true },
        startRendering: false,
        socketFactory: factory,
      }),
    );
    const dialogVisible = () => {
      const scrim = container.querySelector('[aria-label="Somnio"]')?.closest('.overlay-scrim');
      return scrim !== null && scrim !== undefined && !scrim.classList.contains('hidden');
    };
    return { shell, socket: latest, dialogVisible };
  }

  /** Every line shown under the login form. */
  function loginErrors(): string[] {
    return [...container.querySelectorAll('[aria-label="Somnio"] .form-error')]
      .filter((node) => !node.classList.contains('hidden'))
      .map((node) => node.textContent ?? '');
  }

  function loginStatus(): string {
    return loginErrors().join(' / ');
  }

  function wordmarkStatus(): string {
    return container.querySelector('.splash-wordmark__status')?.textContent ?? '';
  }

  function submitLogin(shell: AppShell, container: HTMLElement): void {
    shell.overlays.loginEmail.value = 'tester@example.com';
    const password = container.querySelector('input[type="password"]') as HTMLInputElement;
    password.value = 'hunter22';
    container.querySelector('form')?.dispatchEvent(new Event('submit', { cancelable: true }));
  }

  it('keeps the dialog up while the login is still in flight', () => {
    const { shell, socket, dialogVisible } = loginShell();
    expect(dialogVisible()).toBe(true);

    submitLogin(shell, container);
    socket().open();
    socket().deliverText(
      encodeSomnioMessage({
        tag: 'hello',
        payload: { protocolVersion: SOMNIO_PROTOCOL_CONSTANTS.helloVersion },
      }),
    );

    // `submitLogin` does not touch the overlay; dismissing on submit leaves a rejected password
    // with nothing on screen to return to.
    expect(shell.controller.connectionState).toBe('awaitingLoginResult');
    expect(dialogVisible()).toBe(true);
  });

  /** NPCs speak to the player in the language the login names, so it names the page's. */
  it('names the page language on the login it sends', () => {
    const languages = vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['de-DE']);
    try {
      const { shell, socket } = loginShell();
      submitLogin(shell, container);
      socket().open();
      socket().deliverText(encodeSomnioMessage({ tag: 'hello', payload: { protocolVersion: SOMNIO_PROTOCOL_CONSTANTS.helloVersion } }));
      expect(JSON.parse(socket().sent.at(-1)!)).toMatchObject({ tag: 'login', payload: { locale: 'de' } });
    } finally {
      languages.mockRestore();
      setLocale('en');
    }
  });

  it('leaves the dialog open when the server rejects the credentials', () => {
    const { shell, socket, dialogVisible } = loginShell();
    submitLogin(shell, container);
    socket().open();
    socket().deliverText(
      encodeSomnioMessage({
        tag: 'hello',
        payload: { protocolVersion: SOMNIO_PROTOCOL_CONSTANTS.helloVersion },
      }),
    );

    socket().deliverText(encodeSomnioMessage({ tag: 'loginResult', payload: { result: 'badCredentials' } }));

    expect(dialogVisible()).toBe(true);
    expect(shell.controller.connectionState).toBe('disconnected');
    // The panels stay hidden until the player is in the world, so the reason is said on the card.
    expect(loginStatus()).toBe('Bad credentials.');
    expect(shell.hud.root.classList.contains('hidden')).toBe(true);
  });

  /** A status left standing while the next attempt is under way reads as that attempt's answer. */
  it('clears the reason from the card as soon as the next login is submitted', () => {
    const { shell, socket } = loginShell();
    submitLogin(shell, container);
    socket().open();
    socket().deliverText(encodeSomnioMessage({ tag: 'hello', payload: { protocolVersion: SOMNIO_PROTOCOL_CONSTANTS.helloVersion } }));
    socket().deliverText(encodeSomnioMessage({ tag: 'loginResult', payload: { result: 'badCredentials' } }));
    expect(loginStatus()).toBe('Bad credentials.');

    submitLogin(shell, container);

    expect(loginStatus()).toBe('');
  });

  /** The form's own check is the newer word, so it stands in for the server's last one rather than beside it. */
  it("shows the form's own check in place of the server's reason, never both", () => {
    const { shell, socket } = loginShell();
    submitLogin(shell, container);
    socket().open();
    socket().deliverText(encodeSomnioMessage({ tag: 'hello', payload: { protocolVersion: SOMNIO_PROTOCOL_CONSTANTS.helloVersion } }));
    socket().deliverText(encodeSomnioMessage({ tag: 'loginResult', payload: { result: 'badCredentials' } }));
    expect(loginErrors()).toEqual(['Bad credentials.']);

    (container.querySelector('input[type="password"]') as HTMLInputElement).value = '';
    container.querySelector('form')?.dispatchEvent(new Event('submit', { cancelable: true }));
    shell.render();
    expect(loginErrors()).toEqual(['Bad credentials.']);

    shell.overlays.loginEmail.value = '';
    container.querySelector('form')?.dispatchEvent(new Event('submit', { cancelable: true }));
    shell.render();
    expect(loginErrors()).toEqual(['Enter a valid email address.']);
  });

  it("shows the server's reason for a corrected login, not the form's earlier check", () => {
    const { shell, socket } = loginShell();
    shell.overlays.loginEmail.value = '';
    container.querySelector('form')?.dispatchEvent(new Event('submit', { cancelable: true }));
    expect(loginErrors()).toEqual(['Enter a valid email address.']);

    submitLogin(shell, container);
    socket().open();
    socket().deliverText(encodeSomnioMessage({ tag: 'hello', payload: { protocolVersion: SOMNIO_PROTOCOL_CONSTANTS.helloVersion } }));
    socket().deliverText(encodeSomnioMessage({ tag: 'loginResult', payload: { result: 'badCredentials' } }));

    expect(loginErrors()).toEqual(['Bad credentials.']);
  });

  /** A refused login never attached, so nothing restarts the reel; it must not have stopped. */
  it('keeps the reel playing while a login is under way and after the server refuses it', () => {
    const { shell, socket } = loginShell();
    const splash = shell.splash!;
    splash.update(0.05);
    submitLogin(shell, container);
    socket().open();
    socket().deliverText(encodeSomnioMessage({ tag: 'hello', payload: { protocolVersion: SOMNIO_PROTOCOL_CONSTANTS.helloVersion } }));
    expect(shell.controller.connectionState).toBe('awaitingLoginResult');
    splash.update(0.05);
    expect(splash.currentShotId).toBe('town');

    socket().deliverText(encodeSomnioMessage({ tag: 'loginResult', payload: { result: 'badCredentials' } }));
    splash.update(0.05);
    expect(splash.currentShotId).toBe('town');
  });

  /** The world being joined arrives while the card is still up; the reel must not frame or light it meanwhile. */
  it('stops the reel at the join, before the player is placed', () => {
    const { shell, socket } = loginShell();
    const splash = shell.splash!;
    const deliver = (message: SomnioMessage): void => socket().deliverText(encodeSomnioMessage(message));
    splash.update(0.05);
    expect(splash.currentShotId).toBe('town');
    submitLogin(shell, container);
    socket().open();
    deliver({ tag: 'hello', payload: { protocolVersion: SOMNIO_PROTOCOL_CONSTANTS.helloVersion } });
    deliver({ tag: 'loginResult', payload: { result: 'ok' } });
    deliver(enterSpaceFrame());
    deliver(sectorFrame(outdoorSector('Meadow', { x: 0, z: 0 })));
    expect(shell.controller.inWorld).toBe(false);

    splash.update(0.05);

    expect(splash.currentShotId).toBeUndefined();
  });

  it('says nothing under the wordmark while another card than the login is up', () => {
    const { shell, socket } = loginShell();
    submitLogin(shell, container);
    socket().deliverError();
    expect(loginStatus()).toBe('The server is currently not reachable. Try again later.');

    shell.controller.presentedOverlay = { kind: 'registration' };

    expect(wordmarkStatus()).toBe('');
    expect(loginStatus()).toBe('');
  });

  /**
   * The splash gives way when the player's own body is in the world, not at `enterSpace`, and a later
   * join, which clears the entities before the body returns, never brings it back.
   */
  it('shows the panels in place of the splash once the player stands in the world, and keeps them through a door', () => {
    const { shell, socket } = loginShell();
    const deliver = (message: SomnioMessage): void => socket().deliverText(encodeSomnioMessage(message));
    const shown = () => ({
      panels: !shell.hud.root.classList.contains('hidden'),
      veil: !container.querySelector('.splash-veil')!.classList.contains('hidden'),
      wordmark: !container.querySelector('.splash-wordmark')!.classList.contains('hidden'),
      // Takes the in-game menus' own scrim away only while the veil darkens instead.
      prelogin: container.classList.contains('somnio-prelogin'),
    });
    submitLogin(shell, container);
    socket().open();
    deliver({ tag: 'hello', payload: { protocolVersion: SOMNIO_PROTOCOL_CONSTANTS.helloVersion } });
    deliver({ tag: 'loginResult', payload: { result: 'ok' } });
    expect(shown()).toEqual({ panels: false, veil: true, wordmark: true, prelogin: true });

    deliver(enterSpaceFrame());
    expect(shown()).toEqual({ panels: false, veil: true, wordmark: true, prelogin: true });

    deliver(sectorFrame(outdoorSector('Meadow', { x: 0, z: 0 })));
    deliver(entityFrame());
    expect(shown()).toEqual({ panels: true, veil: false, wordmark: false, prelogin: false });

    deliver(enterSpaceFrame('EdariaInn'));
    expect(shown()).toEqual({ panels: true, veil: false, wordmark: false, prelogin: false });
  });

  /**
   * A hidden tab draws no frames, so a login can complete there with nothing to halt the reel; the
   * tab coming back must not frame or light the game as the shot it left.
   */
  it('plays the reel only until a session attaches, and from its first shot again once the login card returns', () => {
    const { shell, socket } = loginShell();
    const splash = shell.splash!;
    const deliver = (message: SomnioMessage): void => socket().deliverText(encodeSomnioMessage(message));
    splash.update(0.05);
    expect(splash.currentShotId).toBe('town');
    tabTo('hidden');
    tabTo('visible');
    expect(splash.dipOpacity).toBe(1);

    tabTo('hidden');
    submitLogin(shell, container);
    socket().open();
    deliver({ tag: 'hello', payload: { protocolVersion: SOMNIO_PROTOCOL_CONSTANTS.helloVersion } });
    deliver({ tag: 'loginResult', payload: { result: 'ok' } });
    deliver(enterSpaceFrame());
    deliver(sectorFrame(outdoorSector('Meadow', { x: 0, z: 0 })));
    deliver(entityFrame());
    const gameScale = shell.scene!._cameraScale();
    tabTo('visible');
    expect(shell.scene!._cameraScale()).toBe(gameScale);
    expect(splash.dipOpacity).toBe(0);
    splash.update(0.05);
    expect(splash.currentShotId).toBeUndefined();

    shell.controller.logOut();
    splash.update(0.05);
    expect(splash.currentShotId).toBe('town');
  });

  it('shows the newest chat line once the panels appear, though the lines came while they were hidden', () => {
    const { shell, socket } = loginShell();
    const scrollback = laidOutScrollback(shell.hud.root);
    const deliver = (message: SomnioMessage): void => socket().deliverText(encodeSomnioMessage(message));
    submitLogin(shell, container);
    socket().open();
    deliver({ tag: 'hello', payload: { protocolVersion: SOMNIO_PROTOCOL_CONSTANTS.helloVersion } });
    deliver({ tag: 'loginResult', payload: { result: 'ok' } });
    for (const line of joinedLines(20)) shell.controller.appendChat(line);

    deliver(enterSpaceFrame());
    deliver(sectorFrame(outdoorSector('Meadow', { x: 0, z: 0 })));
    deliver(entityFrame());

    expect(scrollback.scrollTop).toBe(scrollback.scrollHeight - scrollback.clientHeight);
  });

  /** A resume skips the card, so the join itself names the people the own frame says, whatever this browser stored. */
  it("names the player's people on their own frame after a resume in a browser that never listed the dreamer", () => {
    localStorage.clear();
    localStorage.setItem('somnio.sessionToken', JSON.stringify({ token: 'tok', expiresAt: Date.now() + 60_000 }));
    try {
      const { socket } = loginShell();
      const deliver = (message: SomnioMessage): void => socket().deliverText(encodeSomnioMessage(message));
      socket().open();
      deliver({ tag: 'hello', payload: { protocolVersion: SOMNIO_PROTOCOL_CONSTANTS.helloVersion } });
      deliver({ tag: 'loginResult', payload: { result: 'ok' } });
      deliver(enterSpaceFrame('outdoors', 0, 'umbrae'));
      deliver(sectorFrame(outdoorSector('Meadow', { x: 0, z: 0 })));
      deliver(entityFrame());

      expect(container.querySelector('.hud-unit--self .hud-unit__traits')?.textContent).toBe('Umbrae · No role yet');
    } finally {
      localStorage.removeItem('somnio.sessionToken');
    }
  });

  /** A remembered session resumes with no card up, so its retry is said under the wordmark. */
  it('says a silent resume is reconnecting under the wordmark', () => {
    localStorage.setItem('somnio.sessionToken', JSON.stringify({ token: 'tok', expiresAt: Date.now() + 60_000 }));
    try {
      const { shell, socket } = loginShell();
      shell.controller.scheduleResume = () => {};
      expect(shell.controller.presentedOverlay).toBeUndefined();
      socket().open();
      socket().deliverText(encodeSomnioMessage({ tag: 'hello', payload: { protocolVersion: SOMNIO_PROTOCOL_CONSTANTS.helloVersion } }));

      socket().deliverText(encodeSomnioMessage({ tag: 'loginResult', payload: { result: 'alreadyLoggedIn' } }));

      expect(wordmarkStatus()).toBe('Reconnecting...');
    } finally {
      localStorage.removeItem('somnio.sessionToken');
    }
  });

  it('says a resume waits for the world, offers after 3 s to load it again, and lets the player leave from the game menu', () => {
    localStorage.setItem('somnio.sessionToken', JSON.stringify({ token: 'tok', expiresAt: Date.now() + 60_000 }));
    vi.spyOn(WorldScene.prototype, 'joinPrepared').mockReturnValue(false);
    const retry = vi.spyOn(WorldScene.prototype, 'retryEntry').mockImplementation(() => {});
    let clock = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => clock);
    try {
      const { shell } = loginShell();
      const note = container.querySelector('.splash-wordmark .loading-note')!;
      const again = note.querySelector('button')!;
      const after = (ms: number): boolean[] => {
        clock += ms;
        (shell as unknown as { onFrame(timestamp: number): void }).onFrame(clock);
        return [note, again].map((node) => node.closest('.hidden') === null);
      };
      expect([after(0), after(2999), after(1)]).toEqual([
        [true, false],
        [true, false],
        [true, true],
      ]);
      // Over the dark, with no reel staged whose models would load ahead of the player's own.
      expect([shell.splash!.currentShotId, container.querySelector<HTMLElement>('.splash-dip')!.style.opacity]).toEqual([undefined, '1']);
      again.click();
      expect(retry).toHaveBeenCalledOnce();

      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
      expect(shell.controller.presentedOverlay?.kind).toBe('gameMenu');
      shell.controller.leaveGame();
      expect([shell.controller.awaitingModels, localStorage.getItem('somnio.sessionToken')]).toEqual([false, null]);
    } finally {
      localStorage.removeItem('somnio.sessionToken');
    }
  });

  it('names the login dialog without a visible title, and shows the wordmark over it', () => {
    loginShell();
    const login = container.querySelector('[aria-label="Somnio"]')!;
    expect(login.querySelector('.overlay-title')).toBeNull();
    const wordmark = container.querySelector<HTMLImageElement>('.splash-wordmark__image')!;
    expect(wordmark.getAttribute('alt')).toBe('Somnio');
    expect(wordmark.getAttribute('src')).toBe('/assets/Branding/somnio-wordmark.png');
    expect(wordmark.closest('.hidden')).toBeNull();
  });

  it('replaces the dialog with the version notice on a skewed hello', () => {
    const { shell, socket, dialogVisible } = loginShell();
    submitLogin(shell, container);
    socket().open();

    socket().deliverText(
      encodeSomnioMessage({
        tag: 'hello',
        payload: { protocolVersion: SOMNIO_PROTOCOL_CONSTANTS.helloVersion + 1 },
      }),
    );

    // The same unrendered-assignment bug: the skew overlay is presented from the hello handler,
    // which no chat line or session change follows.
    expect(dialogVisible()).toBe(false);
    expect(shell.controller.presentedOverlay?.kind).toBe('updateRequired');
    const notice = container.querySelector('[aria-label="Update required"]')?.closest('.overlay-scrim');
    expect(notice?.classList.contains('hidden')).toBe(false);
    expect(container.querySelector('.splash-wordmark')?.classList.contains('hidden')).toBe(false);
  });

  it('takes the dialog down once the world arrives', () => {
    const { shell, socket, dialogVisible } = loginShell();
    submitLogin(shell, container);
    socket().open();
    socket().deliverText(
      encodeSomnioMessage({
        tag: 'hello',
        payload: { protocolVersion: SOMNIO_PROTOCOL_CONSTANTS.helloVersion },
      }),
    );
    socket().deliverText(encodeSomnioMessage({ tag: 'loginResult', payload: { result: 'ok' } }));
    expect(dialogVisible()).toBe(true);

    socket().deliverText(encodeSomnioMessage(enterSpaceFrame('EdariaLibrary')));

    expect(dialogVisible()).toBe(false);
    expect(shell.controller.presentedOverlay).toBeUndefined();
  });
});

describe('a phone held upright', () => {
  const { innerWidth, innerHeight } = window;
  let container: HTMLElement;

  beforeEach(() => {
    container = element('div');
    document.body.append(container);
  });

  afterEach(() => {
    container.remove();
    // happy-dom's navigator and window are shared across tests in the file, so the stubs have to be
    // undone or every later `matchMedia` keeps answering for an upright phone.
    Object.defineProperty(window.navigator, 'maxTouchPoints', { value: 0, configurable: true });
    layOut(innerWidth, innerHeight);
  });

  const turnCard = (): Element | undefined =>
    [...container.querySelectorAll('.blocking-notice:not(.hidden)')].find((notice) => notice.textContent?.includes('Turn your phone sideways.'));

  /**
   * The stub is what makes a coarse pointer here: happy-dom derives `(pointer: coarse)` from
   * `navigator.maxTouchPoints`, which defaults to 0.
   */
  function phone(width: number, height: number): AppShell {
    Object.defineProperty(window.navigator, 'maxTouchPoints', { value: 1, configurable: true });
    layOut(width, height);
    return ownShell(new AppShell({ container, capabilities: { hasWebGL: true }, startRendering: false }));
  }

  it('is asked to turn, and plays once it is on its side', () => {
    const shell = phone(390, 844);
    expect(turnCard()?.textContent).toContain('tap');
    expect(shell.scene).toBeDefined();

    layOut(844, 390);
    expect(turnCard()).toBeUndefined();

    layOut(390, 844);
    expect(turnCard()).toBeDefined();
  });

  it('plays straight away on its side', () => {
    phone(844, 390);
    expect(turnCard()).toBeUndefined();
  });

  /**
   * iOS Chrome turns the window before the page settles at its new height, and tells nothing once
   * it does, so the world is framed by what the root reports. happy-dom lays nothing out, so the
   * root's size is stood in for.
   */
  it('frames the world by the height the page settles at after the turn', () => {
    const box = { width: 390, height: 844 };
    Object.defineProperties(container, { clientWidth: { get: () => box.width }, clientHeight: { get: () => box.height } });
    const shell = phone(390, 844);
    const aspect = (): number => {
      const { left, right, top, bottom } = shell.scene!.camera;
      return (right - left) / (top - bottom);
    };

    // As an iPhone measured it mid-turn: the window is on its side already, the root not yet.
    Object.assign(box, { width: 734, height: 665 });
    layOut(734, 337);
    expect(aspect()).toBeCloseTo(734 / 665);

    box.height = 337;
    reportSizes();
    expect(aspect()).toBeCloseTo(734 / 337);
  });

  it.each([
    ['a tablet held upright', 768, 1024, 1],
    ['a narrow desktop window', 390, 844, 0],
  ])('leaves %s to play', (_label, width, height, touchPoints) => {
    Object.defineProperty(window.navigator, 'maxTouchPoints', { value: touchPoints, configurable: true });
    layOut(width, height);
    ownShell(new AppShell({ container, capabilities: { hasWebGL: true }, startRendering: false }));
    expect(container.querySelector('.blocking-notice:not(.hidden)')).toBeNull();
  });
});

describe("a mouse's HUD as the window is resized", () => {
  const { innerWidth, innerHeight } = window;
  let container: HTMLElement;

  beforeEach(() => {
    container = element('div');
    document.body.append(container);
  });

  afterEach(() => {
    container.remove();
    layOut(innerWidth, innerHeight);
  });

  it('shrinks to fit a small window and grows back to its size in a large one', () => {
    const shell = ownShell(new AppShell({ container, capabilities: { hasWebGL: true }, startRendering: false }));
    const scale = (): string => shell.hud.root.style.getPropertyValue('--hud-scale');

    layOut(560, 360);
    expect(scale()).toBe('0.55');

    layOut(1280, 720);
    expect(scale()).toBe('1');
  });
});

describe("the world's flames", () => {
  const native = window.matchMedia.bind(window);
  let container: HTMLElement;

  beforeEach(() => {
    container = element('div');
    document.body.append(container);
  });

  afterEach(() => {
    container.remove();
    vi.restoreAllMocks();
  });

  /** How bright a candle in a room burns over three ticks of the shell's scene, for a player who does or does not ask for reduced motion. */
  function candle(reduceMotion: boolean): number[] {
    vi.spyOn(window, 'matchMedia').mockImplementation((query) => {
      const list = native(query);
      if (query === '(prefers-reduced-motion: reduce)') Object.defineProperty(list, 'matches', { value: reduceMotion });
      return list;
    });
    const scene = ownShell(new AppShell({ container, capabilities: { hasWebGL: true }, startRendering: false })).scene!;
    scene.addSector(interiorSector('EdariaInn', { placements: [{ id: 'candle-1', modelId: 'candle', x: 2, z: 2, yaw: 0, elevation: 0 }] }));
    return [0.2, 0.2, 0.2].map((dt) => {
      scene.tick(dt);
      return scene.scene.children.find((child): child is THREE.PointLight => child instanceof THREE.PointLight && child.intensity > 0)!.intensity;
    });
  }

  it('flicker, and hold steady for a player who asks for reduced motion', () => {
    expect(new Set(candle(false)).size).toBe(3);
    expect(new Set(candle(true)).size).toBe(1);
  });
});

describe('the registration form validates before it sends', () => {
  let container: HTMLElement;

  beforeEach(() => {
    container = element('div');
    document.body.append(container);
  });

  afterEach(() => {
    container.remove();
  });

  interface RegistrationRig {
    fields: Record<'email' | 'password' | 'repeat', HTMLInputElement>;
    lastForm: () => RegistrationForm | undefined;
    submit: () => void;
    forms: number;
    error: () => string;
    shell: AppShell;
  }

  function registrationRig(container: HTMLElement): RegistrationRig {
    let submissions = 0;
    let lastForm: RegistrationForm | undefined;
    const shell = ownShell(
      new AppShell({
        container,
        capabilities: { hasWebGL: true },
        startRendering: false,
        socketFactory: fakeSocketFactory().factory,
      }),
    );
    shell.overlays.present({ kind: 'registration' });
    const rig = {
      shell,
      get forms() {
        return submissions;
      },
    } as unknown as RegistrationRig;

    // The registration card is the second dialog; its form asks for the password twice where login asks once.
    const forms = [...container.querySelectorAll('form')];
    const form = forms.find((each) => each.querySelectorAll('input[type="password"]').length === 2);
    if (form === undefined) throw new Error('registration form not found');
    const inputs = [...form.querySelectorAll('input')];
    const passwords = inputs.filter((each) => each.type === 'password');
    const email = inputs.find((each) => each.type === 'email');
    const password = passwords[0];
    const repeat = passwords[1];
    if (email === undefined || password === undefined || repeat === undefined) {
      throw new Error('registration fields not found');
    }

    shell.controller.register = (form) => {
      submissions += 1;
      lastForm = form;
    };

    return Object.assign(rig, {
      fields: { email, password, repeat },
      lastForm: () => lastForm,
      submit: () => form.dispatchEvent(new Event('submit', { cancelable: true })),
      error: () => form.parentElement?.querySelector('.form-error')?.textContent ?? '',
    });
  }

  function fill(rig: RegistrationRig, overrides: Partial<Record<string, string>> = {}): void {
    rig.fields.email.value = overrides['email'] ?? 'tester@example.com';
    rig.fields.password.value = overrides['password'] ?? 'hunter22';
    rig.fields.repeat.value = overrides['repeat'] ?? 'hunter22';
  }

  it('sends when every field is valid', () => {
    const rig = registrationRig(container);
    fill(rig);
    rig.submit();
    expect(rig.forms).toBe(1);
  });

  /** Asserting the call happened is not enough: it fires whatever the form carries. */
  it('carries the typed fields through to the register call', () => {
    const rig = registrationRig(container);
    fill(rig);
    rig.submit();

    expect(rig.lastForm()).toEqual({ email: 'tester@example.com', password: 'hunter22', passwordRepeat: 'hunter22' });
  });

  /**
   * Three validation branches share two messages, so any one of them can be lost without changing
   * what the other tests observe. `onRegister` *not* firing is the assertion that matters: a form
   * that validated nothing would send and let the server answer `.failure`, which renders as an
   * unexplained "Registration failed." the player cannot act on.
   */
  it.each([
    ['an empty email', { email: '' }],
    ['an email that is not an address', { email: 'tester@example' }],
    ['an over-cap email', { email: `${'a'.repeat(60)}@example.com` }],
    ['a short password', { password: 'short', repeat: 'short' }],
    ['mismatched passwords', { repeat: 'different' }],
  ])('refuses to send with %s', (_label, overrides) => {
    const rig = registrationRig(container);
    fill(rig, overrides);
    rig.submit();
    expect(rig.forms).toBe(0);
    expect(rig.error()).not.toBe('');
  });

  /** The reason has to reach the form the player is looking at, each result with its own sentence. */
  it.each([
    ['emailExists', 'Another account already uses that email.'],
    ['failure', 'Registration failed.'],
    ['throttled', 'Too many attempts. Wait a little before trying again.'],
  ] as const)('shows the reason for a %s result in the registration form', (result, reason) => {
    const rig = registrationRig(container);
    // The controller owns the overlay: the repaint after a result presents whatever it holds.
    rig.shell.controller.presentedOverlay = { kind: 'registration' };
    const visibleErrors = () =>
      [...container.querySelectorAll('.form-error')].filter((node) => node.closest('.hidden') === null).map((node) => node.textContent);
    expect(visibleErrors()).toEqual([]);

    rig.shell.controller.dispatch({ tag: 'registerResult', payload: { result } });

    expect(visibleErrors()).toEqual([reason]);
  });

  /** A successful registration returns to a login form that is already filled in. */
  it('pre-fills the login form from the registration values', () => {
    const rig = registrationRig(container);
    fill(rig);
    rig.submit();
    expect(rig.shell.overlays.loginEmail.value).toBe('tester@example.com');
  });
});

describe('leaving the game clears every credential surface', () => {
  let container: HTMLElement;

  beforeEach(() => {
    container = element('div');
    document.body.append(container);
  });

  afterEach(() => {
    container.remove();
  });

  /**
   * Every credential-bearing field in the card, seeded so a clear is observable. Shared because the
   * cases below differ only in what triggers the clear: duplicating the sweep would mean a new
   * field type could be added to one copy and missed by the other, leaving the wiring cases green
   * while a plaintext password survived in the DOM.
   */
  function credentialRig(host: HTMLElement) {
    const { factory, latest } = fakeSocketFactory();
    const shell = ownShell(new AppShell({ container: host, startRendering: false, socketFactory: factory }));
    const inputs = [...host.querySelectorAll('input')];
    const filled = inputs.filter((input) => input.type === 'text' || input.type === 'password' || input.type === 'email');
    for (const input of filled) input.value = 'leaked-value';
    const remember = inputs.find((input) => input.type === 'checkbox');
    if (remember !== undefined) remember.checked = true;
    return { shell, filled, remember, socket: latest };
  }

  function expectCleared(rig: ReturnType<typeof credentialRig>) {
    for (const input of rig.filled) expect(input.value).toBe('');
    if (rig.remember !== undefined) expect(rig.remember.checked).toBe(false);
  }

  /**
   * The registration form is reachable from the same card and holds a plaintext password, so an
   * abandoned sign-up must not survive the departing player either. Nothing else clears it: the
   * login form is wiped on this same path, but `submitRegistration` only ever writes.
   */
  it('empties the registration form too, not only the login form', () => {
    const rig = credentialRig(container);
    rig.shell.overlays.clearCredentialForms();
    expectCleared(rig);
  });

  /**
   * Drives the whole composition rather than `clearCredentialForms` directly. The controller tests
   * prove `endSessionIdentity` fires its callback and the test above proves the callback empties
   * both forms, but neither observes the wire between them — remove `onSessionIdentityEnded` from
   * `AppShell` and both still pass while a real Log Out leaves two plaintext passwords in the DOM.
   */
  it('empties the forms through the real Log Out wiring, not just the method', () => {
    const rig = credentialRig(container);
    rig.shell.controller.logOut();
    expectCleared(rig);
  });

  /**
   * The path the player does not choose. A dropped connection returns them to the login card with
   * no action on their part, so it has to empty the forms for the same reason Log Out does —
   * otherwise a server restart is enough to leave one player's password in front of the next.
   */
  it('empties the forms when the connection drops, not only on an explicit leave', () => {
    const rig = credentialRig(container);
    rig.shell.controller.beginSession({
      kind: 'login',
      credentials: { email: 'ida@example.com', password: 'hunter2-long', rememberMe: false },
    });
    rig.socket().open();
    // A peer close with nothing user-initiated behind it — a server restart is enough.
    rig.socket().deliverClose();
    expectCleared(rig);
  });
});

describe("the game menu's Log Out Other Browsers", () => {
  let container: HTMLElement;

  beforeEach(() => {
    setLocale('en');
    container = element('div');
    document.body.append(container);
  });

  afterEach(() => {
    container.remove();
    localStorage.removeItem('somnio.sessionToken');
  });

  /**
   * A login answered up to the join, with the player's own body placed only when `placed`, `others`
   * other browsers remembered, and this one remembered too only when `rememberMe`.
   */
  function joined(placed: boolean, { others = 1, rememberMe = false }: { others?: number; rememberMe?: boolean } = {}) {
    const { factory, latest } = fakeSocketFactory();
    const shell = ownShell(new AppShell({ container, capabilities: { hasWebGL: true }, startRendering: false, socketFactory: factory }));
    shell.controller.beginSession({ kind: 'login', credentials: { email: 'ida@example.com', password: 'hunter2-long', rememberMe } });
    const socket = latest();
    const deliver = (message: SomnioMessage): void => socket.deliverText(encodeSomnioMessage(message));
    socket.open();
    deliver({ tag: 'hello', payload: { protocolVersion: SOMNIO_PROTOCOL_CONSTANTS.helloVersion } });
    deliver({ tag: 'loginResult', payload: { result: 'ok' } });
    if (rememberMe) deliver({ tag: 'sessionToken', payload: { token: 'tok', expiresInSeconds: 60 } });
    deliver(enterSpaceFrame());
    if (placed) deliver(entityFrame());
    deliver({ tag: 'otherSessions', payload: { count: others } });
    const escape = (): void => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    const presented = (): Element => container.querySelector('.overlay-scrim:not(.hidden)')!;
    const visible = (): string[] =>
      [...presented().querySelectorAll('button')].filter((node) => node.closest('.hidden') === null).map((node) => node.textContent ?? '');
    const press = (label: string): void => [...presented().querySelectorAll('button')].find((node) => node.textContent === label)!.click();
    return { shell, socket, deliver, escape, visible, press, presented };
  }

  it('is not offered while the player is not yet in the world', () => {
    const g = joined(false);
    g.escape();
    expect(g.shell.controller.presentedOverlay?.kind).toBe('gameMenu');
    expect(g.visible()).toEqual(['Resume', 'Options', 'Leave Game', 'About Somnio']);
  });

  it('is not offered on a browser that holds no token when no other browser remembers the account', () => {
    const g = joined(true, { others: 0 });
    g.escape();
    expect(g.visible()).toEqual(['Resume', 'Options', 'Leave Game', 'About Somnio']);
  });

  /** A copy of this browser's token shares its session, so no count shows it, and only this action ends it while the player stays in. */
  it('is offered on a remembered browser when no other browser remembers the account, and stays after the action', () => {
    const g = joined(true, { others: 0, rememberMe: true });
    g.escape();
    expect(g.visible()).toEqual(['Resume', 'Options', 'Leave Game', 'Log Out Other Browsers', 'About Somnio']);
    g.deliver({ tag: 'sessionToken', payload: { token: 'fresh', expiresInSeconds: 60 } });
    g.deliver({ tag: 'otherSessionsRevoked', payload: { revoked: true, count: 0 } });
    expect(g.visible()).toContain('Log Out Other Browsers');
  });

  /** The count is the join's last frame, so a menu opened as the world arrives is up before it lands. */
  it('appears in a menu already open when the count arrives', () => {
    const g = joined(false, { others: 0 });
    g.escape();
    g.deliver(entityFrame());
    expect(g.visible()).not.toContain('Log Out Other Browsers');
    g.deliver({ tag: 'otherSessions', payload: { count: 1 } });
    expect(g.visible()).toContain('Log Out Other Browsers');
  });

  it('is withdrawn once the other browsers are logged out', () => {
    const g = joined(true);
    g.deliver({ tag: 'otherSessionsRevoked', payload: { revoked: true, count: 1 } });
    g.escape();
    expect(g.visible()).toEqual(['Resume', 'Options', 'Leave Game', 'About Somnio']);
  });

  it('asks in a dialog of its own, and Cancel goes back to the menu', () => {
    const g = joined(true);
    g.escape();
    expect(g.visible()).toEqual(['Resume', 'Options', 'Leave Game', 'Log Out Other Browsers', 'About Somnio']);
    g.press('Log Out Other Browsers');
    expect(g.shell.controller.presentedOverlay?.kind).toBe('logOutOtherBrowsers');
    expect(g.visible()).toEqual(['Log Them Out', 'Cancel']);
    expect(g.presented().textContent).toContain('Every other browser that remembers your password will have to log in again.');
    g.press('Cancel');
    expect(g.shell.controller.presentedOverlay?.kind).toBe('gameMenu');
  });

  it('goes back to the menu on Escape', () => {
    const g = joined(true);
    g.escape();
    g.press('Log Out Other Browsers');
    g.escape();
    expect(g.shell.controller.presentedOverlay?.kind).toBe('gameMenu');
  });

  it('sends revokeOtherSessions and closes the menu on confirm', () => {
    const g = joined(true);
    g.escape();
    g.socket.sent.length = 0;
    g.press('Log Out Other Browsers');
    g.press('Log Them Out');
    expect(g.socket.sent.map((text) => decodeSomnioMessage(text))).toEqual([{ tag: 'revokeOtherSessions', payload: {} }]);
    expect(g.shell.controller.presentedOverlay).toBeUndefined();
  });
});

describe('the dreamer screens', () => {
  let container: HTMLElement;

  beforeEach(() => {
    setLocale('en');
    container = element('div');
    document.body.append(container);
  });

  afterEach(() => {
    container.remove();
  });

  const place = { spaceId: 'outdoors', x: 10, z: 10 };
  const saibot: CharacterSummaryMessage = {
    id: 'saibot',
    name: 'Saibot',
    people: 'vigils',
    role: 'fighter',
    level: 9,
    outfit: [{ slot: 'mainHand', baseId: 'sword', tier: 1 }],
    place,
  };
  const ida: CharacterSummaryMessage = { id: 'ida', name: 'Ida', people: 'umbrae', level: 1, outfit: [], place };

  /** A login answered up to the card, listing `characters`. */
  function onCard(characters: CharacterSummaryMessage[]) {
    const { factory, latest } = fakeSocketFactory();
    const shell = ownShell(new AppShell({ container, capabilities: { hasWebGL: true }, startRendering: false, socketFactory: factory }));
    shell.controller.beginSession({ kind: 'login', credentials: { email: 'saibot@example.com', password: 'hunter2-long', rememberMe: false } });
    const socket = latest();
    const deliver = (message: SomnioMessage): void => socket.deliverText(encodeSomnioMessage(message));
    socket.open();
    deliver({ tag: 'hello', payload: { protocolVersion: SOMNIO_PROTOCOL_CONSTANTS.helloVersion } });
    deliver({ tag: 'loginResult', payload: { result: 'ok' } });
    deliver({ tag: 'characters', payload: { characters } });
    socket.sent.length = 0;
    const presented = (): Element => container.querySelector('.overlay-scrim:not(.hidden)')!;
    const visible = (): string[] =>
      [...presented().querySelectorAll('button')].filter((node) => node.closest('.hidden') === null).map((node) => node.textContent ?? '');
    const press = (label: string, index = 0): void => [...presented().querySelectorAll('button')].filter((node) => node.textContent === label)[index]!.click();
    const rowButtons = (): HTMLButtonElement[] => [...presented().querySelectorAll<HTMLButtonElement>('.dreamer-row')];
    const rows = (): string[] => rowButtons().map((node) => [...node.querySelectorAll('.dreamer-row__who > *')].map((part) => part.textContent).join(' | '));
    const choose = (name: string): void =>
      rowButtons()
        .find((node) => node.querySelector('strong')!.textContent === name)!
        .click();
    /** Whom Play sends in: the row pressed, which the name over the body says too. */
    const chosen = (): string[] => [
      ...rowButtons()
        .filter((node) => node.getAttribute('aria-pressed') === 'true')
        .map((node) => node.querySelector('strong')!.textContent),
      presented().querySelector('.dreamer-who strong')!.textContent,
    ];
    const sent = (): SomnioMessage[] => socket.sent.map((text) => decodeSomnioMessage(text));
    const error = (): string => [...presented().querySelectorAll('.dreamer-error')].find((node) => !node.classList.contains('hidden'))?.textContent ?? '';
    const escape = (): void => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    return { shell, deliver, presented, visible, press, rows, rowButtons, choose, chosen, sent, error, escape };
  }

  it('lists each dreamer by name, level, and role, and names the chosen one with their people, one this build does not know as sent', () => {
    const card = onCard([saibot, ida, { id: 'odd', name: '健さん', people: 'somnambuli', level: 1, outfit: [], place }]);

    expect(card.shell.controller.presentedOverlay?.kind).toBe('characters');
    expect(card.rows()).toEqual(['Saibot | Level 9 · Fighter', 'Ida | Level 1 · No role yet', '健さん | Level 1 · No role yet']);
    const traits = (): string => card.presented().querySelector('.dreamer-who span')!.textContent;
    expect(traits()).toBe('Level 9 · Vigils · Fighter');
    card.choose('健さん');
    expect(traits()).toBe('Level 1 · somnambuli · No role yet');
  });

  it('plays the dreamer played last until another is chosen from the list', () => {
    const card = onCard([saibot, ida]);
    expect(card.chosen()).toEqual(['Saibot', 'Saibot']);
    card.choose('Ida');
    expect(card.chosen()).toEqual(['Ida', 'Ida']);
    expect(card.visible()).toContain('Delete Ida');
    card.press('Play');
    expect(card.sent()).toEqual([{ tag: 'selectCharacter', payload: { characterId: 'ida' } }]);
  });

  it('has the world round the dreamer before the player loaded ahead, the one played last, one chosen, or one just made', () => {
    const card = onCard([saibot, ida]);
    const prepared = vi.spyOn(card.shell.controller, 'prepareCharacter');
    card.choose('Ida');
    card.deliver({ tag: 'characters', payload: { characters: [ida, saibot] } });
    card.deliver({ tag: 'characters', payload: { characters: [ida, saibot, { ...ida, id: 'mira', name: 'Mira' }] } });
    card.deliver({ tag: 'characters', payload: { characters: [saibot, ida] } });
    expect(prepared.mock.calls).toEqual([['ida'], ['ida'], ['mira'], ['saibot']]);
  });

  it('plays a dreamer double clicked in the list, once', () => {
    const card = onCard([saibot, ida]);
    const row = card.rowButtons()[1]!;
    for (const type of ['click', 'click', 'dblclick']) row.dispatchEvent(new MouseEvent(type, { bubbles: true }));
    expect(card.sent()).toEqual([{ tag: 'selectCharacter', payload: { characterId: 'ida' } }]);
  });

  /** Until the answer, a second press would reach a player already in the world, which the server closes on. */
  it('holds its buttons still while the server answers, and keeps its rows across a repaint', () => {
    const card = onCard([saibot]);
    const [row] = card.rowButtons();
    card.shell.render();
    const unlocked = (): string[] =>
      [...card.presented().querySelectorAll('button')].filter((node) => node.closest('.hidden') === null && !node.disabled).map((node) => node.textContent);
    card.press('Play');

    // Log Out never has to wait.
    expect(unlocked()).toEqual(['Log Out']);
    card.deliver({ tag: 'characterResult', payload: { result: 'failure' } });
    expect(card.error()).toBe('Could not enter the world. Try again.');
    expect(unlocked()).toEqual([row!.textContent, 'New Dreamer', 'Play', 'Log Out', 'Delete Saibot']);
    expect(card.rowButtons()).toEqual([row]);
  });

  it('says on the card why a dreamer could not be played or deleted, until the next request', () => {
    const card = onCard([saibot, ida]);
    card.press('Play');
    card.deliver({ tag: 'characterResult', payload: { result: 'failure' } });
    expect(card.error()).toBe('Could not enter the world. Try again.');

    card.choose('Ida');
    card.press('Delete Ida');
    card.press('Delete');
    expect(card.error()).toBe('');
    card.deliver({ tag: 'characterResult', payload: { result: 'failure' } });
    expect(card.error()).toBe('Could not delete the dreamer. Try again.');
    expect(card.chosen()).toEqual(['Ida', 'Ida']);

    card.press('Play');
    expect(card.error()).toBe('');
  });

  it('says what to do with no dreamer yet, and offers no new one once the account holds its most', () => {
    const none = onCard([]);
    expect(none.presented().querySelector('.dreamer-panel')!.textContent).toContain('No dreamers yet. Create one to enter the world.');
    expect(none.visible()).toEqual(['New Dreamer', 'Log Out']);
    container.replaceChildren();

    const full = onCard(Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxCharactersPerAccount }, (_, index) => ({ ...ida, id: `ida-${index}` })));
    expect(full.visible()).not.toContain('New Dreamer');
    expect(full.presented().textContent).toContain('Delete a dreamer to make room for a new one.');
  });

  /** The New Dreamer form's parts, once it is up. */
  function newDreamer(card: ReturnType<typeof onCard>) {
    card.press('New Dreamer');
    const presented = card.presented();
    const name = presented.querySelector<HTMLInputElement>('input[type="text"]')!;
    const peoples = [...presented.querySelectorAll<HTMLInputElement>('[role="radiogroup"] input[type="radio"]')];
    const submit = (): void => void presented.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    const words = (): string => presented.querySelector('.people-words')!.textContent;
    const who = (): string => presented.querySelector('.dreamer-who')!.textContent;
    return { name, peoples, submit, words, who };
  }

  it('creates a dreamer of the chosen people, and comes back with the one just made chosen and the form emptied', () => {
    const card = onCard([saibot]);
    const form = newDreamer(card);
    expect(card.shell.controller.presentedOverlay?.kind).toBe('newCharacter');
    expect(form.peoples.map((input) => input.value)).toEqual(['vigils', 'sopors', 'umbrae', 'lumina']);
    form.name.value = 'Ida';
    form.peoples[2]!.click();
    form.submit();
    expect(card.sent()).toEqual([{ tag: 'createCharacter', payload: { name: 'Ida', people: 'umbrae' } }]);

    card.deliver({ tag: 'characters', payload: { characters: [saibot, ida] } });
    card.deliver({ tag: 'characterResult', payload: { result: 'ok' } });

    expect(card.shell.controller.presentedOverlay?.kind).toBe('characters');
    expect(card.rows()).toHaveLength(2);
    expect(card.chosen()).toEqual(['Ida', 'Ida']);
    expect(form.name.value).toBe('');
    expect(form.peoples[0]!.checked).toBe(true);
  });

  it('says who the chosen people are and what they bring', () => {
    const form = newDreamer(onCard([]));
    expect(form.words()).toContain("Born of spring's memory");
    expect(form.words()).toContain('+3 Health · +3 Balance · +2 Spirit');
    expect(form.who()).toBe('Vigilsthe Waking');
    form.peoples[1]!.click();
    expect(form.who()).toBe('Soporsthe Deep');
    expect(form.words()).toBe(
      "Born of winter's memoryStone-skinned giants who speak rarely.Long BreathOut of a fight, your Health comes back half again as fast.+8 Health",
    );
  });

  it.each([
    ['an empty name', '  ', 'Give your dreamer a name first.'],
    ['a name past the cap', '健'.repeat(90), 'That name is too long.'],
  ])('says what is wrong with %s beside the field and sends nothing, until the name changes', (_label, name, said) => {
    const card = onCard([]);
    const form = newDreamer(card);
    form.name.value = name;
    form.submit();
    expect(card.error()).toBe(said);
    expect(form.name.getAttribute('aria-describedby')).toBe(card.presented().querySelector('.dreamer-error')!.id);
    expect(document.activeElement).toBe(form.name);
    expect(card.sent()).toEqual([]);

    form.name.value = 'Ida';
    form.name.dispatchEvent(new Event('input'));
    expect(card.error()).toBe('');
    form.submit();
    expect(card.sent()).toHaveLength(1);
  });

  it("says on the form why the server refused the dreamer's name", () => {
    const card = onCard([]);
    const form = newDreamer(card);
    form.name.value = 'Saibot';
    form.submit();

    card.deliver({ tag: 'characterResult', payload: { result: 'nameExists' } });

    expect(card.shell.controller.presentedOverlay?.kind).toBe('newCharacter');
    expect(card.error()).toBe('Another dreamer already has that name.');
    card.escape();
    expect(card.shell.controller.presentedOverlay?.kind).toBe('characters');
  });

  it('asks before deleting, naming the dreamer, in a dialog of its own, and keeps them chosen on a way back', () => {
    const card = onCard([saibot, ida]);
    card.choose('Ida');
    card.press('Delete Ida');
    expect(card.shell.controller.presentedOverlay?.kind).toBe('deleteCharacter');
    expect(card.presented().textContent).toContain('Ida will be gone for good, with every rank and everything they carry.');
    expect(card.visible()).toEqual(['Delete', 'Cancel']);
    card.press('Cancel');
    expect(card.chosen()).toEqual(['Ida', 'Ida']);
    card.press('New Dreamer');
    card.press('Back');
    expect(card.chosen()).toEqual(['Ida', 'Ida']);
    card.press('Delete Ida');
    card.escape();
    expect(card.chosen()).toEqual(['Ida', 'Ida']);
    expect(card.sent()).toEqual([]);

    card.press('Delete Ida');
    card.press('Delete');

    expect(card.sent()).toEqual([{ tag: 'deleteCharacter', payload: { characterId: 'ida' } }]);
    expect(card.shell.controller.presentedOverlay?.kind).toBe('characters');
    // Neither can name a dreamer who is gone.
    const lockedStill = (): boolean[] =>
      ['Play', 'Delete Ida'].map((label) => [...card.presented().querySelectorAll('button')].find((node) => node.textContent === label)!.disabled);
    expect(lockedStill()).toEqual([true, true]);
    card.deliver({ tag: 'characters', payload: { characters: [saibot] } });
    card.deliver({ tag: 'characterResult', payload: { result: 'ok' } });
    expect(card.chosen()).toEqual(['Saibot', 'Saibot']);
  });

  it('logs out to the login card', () => {
    const card = onCard([saibot]);
    card.press('Log Out');
    expect(card.shell.controller.presentedOverlay?.kind).toBe('login');
    expect(card.shell.controller.connectionState).toBe('disconnected');
  });
});

describe('overlay focus moves on entry, not on every repaint', () => {
  let container: HTMLElement;

  beforeEach(() => {
    container = element('div');
    document.body.append(container);
  });

  afterEach(() => {
    container.remove();
  });

  /**
   * `AppShell` wires `onChatLinesChanged` to `render()`, and `render()` re-presents the current
   * overlay, so focusing on every call moves the caret to field one mid-keystroke: the rest of a
   * password being typed lands in the plaintext email box and Return submits it as the email.
   *
   * One `Overlays` across the whole case on purpose — each overlay is built once and shown or
   * hidden, so a fresh instance per assertion would prove nothing about a repaint.
   */
  it('leaves the caret alone when the login card is presented again', () => {
    const shell = ownShell(new AppShell({ container, startRendering: false }));
    shell.overlays.present({ kind: 'login' });

    const password = [...container.querySelectorAll('input')].find((input) => input.type === 'password');
    expect(password).toBeDefined();
    password!.focus();
    expect(document.activeElement).toBe(password);

    shell.overlays.present({ kind: 'login' });

    expect(document.activeElement).toBe(password);
  });

  it('focuses the first field on entering an overlay, including the registration card', () => {
    const shell = ownShell(new AppShell({ container, startRendering: false }));

    shell.overlays.present({ kind: 'login' });
    expect(document.activeElement).toBe(shell.overlays.loginEmail);

    shell.overlays.present({ kind: 'registration' });
    expect(document.activeElement).not.toBe(shell.overlays.loginEmail);
    expect((document.activeElement as HTMLInputElement | null)?.tagName).toBe('INPUT');
  });
});

describe('the service panel', () => {
  const NOTHING: Inventory = carrying();
  /** A dreamer at the first level with no role and no talent. */
  const NONE: ProgressionMessage = { ...NO_PROGRESSION_MESSAGE, level: 1, experience: 0, talents: [] };
  const FIGHTER: ProgressionMessage = { ...NONE, level: 5, role: 'fighter' };
  /** What the panel is shown by unless a test says otherwise, the windows beside it. */
  const SHOWN: ServicePanelState = {
    progression: NONE,
    people: 'vigils',
    dreamerName: 'Tessaly',
    quests: NO_QUESTS,
    inventory: NOTHING,
    tradeLocked: false,
    buyBack: [],
    beside: true,
    steppedAside: false,
    inFight: false,
    goods: undefined,
    chest: undefined,
  };

  /** On a mouse unless `coarse`. `wall.now` is the time now in epoch milliseconds, by default five hours before the board turns after day 3. */
  function mount({ coarse = false, wall = { now: boardTurnsAt(3) - 5 * 60 * 60 * 1000 } } = {}) {
    const calls: string[] = [];
    /** The time between presses, in milliseconds. */
    const clock = { now: 0 };
    const panel = new ServicePanel(
      {
        onAcceptQuest: (questId) => calls.push(`accept:${questId}`),
        onTurnInQuest: (questId) => calls.push(`turnIn:${questId}`),
        onResetTalents: () => calls.push('resetTalents'),
        onChooseSpec: (spec) => calls.push(`chooseSpec:${spec}`),
        onBuy: (itemId) => calls.push(`buy:${itemId}`),
        onBuyBack: (itemId) => calls.push(`buyBack:${itemId}`),
        onBuyWare: (baseId, count) => calls.push(`buyWare:${baseId}:${count}`),
        onRepair: (itemId) => calls.push(`repair:${itemId ?? 'all'}`),
        onBuyShelf: (shelf) => calls.push(`buyShelf:${shelf}`),
        onOpenBag: () => calls.push('openBag'),
        onClose: () => calls.push('close'),
        onSettled: () => calls.push('settled'),
        carrierName: (carrierId) => committedNPCNames().get(carrierId) ?? carrierId,
      },
      coarse,
      () => wall.now,
      () => clock.now,
    );
    /** Renders with the windows beside the panel unless `shop` says otherwise. */
    const render = (
      npc: ServiceCarrier | undefined,
      progression: ProgressionMessage,
      inventory = NOTHING,
      tradeLocked = false,
      shop: { buyBack?: readonly ItemInstance[]; beside?: boolean; steppedAside?: boolean; goods?: readonly ItemInstance[]; chest?: ShownChest } = {},
    ): void =>
      panel.render(npc, {
        ...SHOWN,
        progression,
        inventory,
        tradeLocked,
        buyBack: shop.buyBack ?? [],
        beside: shop.beside ?? true,
        steppedAside: shop.steppedAside ?? false,
        goods: shop.goods === undefined ? undefined : { day: 3, items: shop.goods },
        chest: shop.chest,
      });
    /** Renders for a dreamer holding the quest, with that much done toward each of its objectives. */
    const holding = (npc: ClientEntity, progression: ProgressionMessage, questId: QuestId, progress: number[], inventory = NOTHING): void =>
      panel.render(npc, { ...SHOWN, progression, quests: { active: [{ questId, progress }], done: [], bounties: [] }, inventory });
    const npc = (service: Service, id = 'npc:EdariaFighterHall/pugnax', name = 'Pugnax') => clientEntity({ id, kind: 'npc', name, service });
    const buttons = (): string[] =>
      [...panel.root.querySelectorAll('button')].map((node) => `${serviceButtonLabel(node)}${node.disabled ? ' (disabled)' : ''}`);
    const press = (label: string): void => {
      const node = [...panel.root.querySelectorAll('button')].find((candidate) => serviceButtonLabel(candidate) === label);
      if (node === undefined) throw new Error(`no button "${label}"`);
      node.click();
    };
    const text = (): string => panel.root.textContent ?? '';
    const quest = (id: string): string => readOut(panel.root.querySelector(`[data-quest="${id}"]`));
    /** Renders for a dreamer whose quest log is this, a level-5 Fighter unless `progression` says otherwise. */
    const reading = (carrier: ServiceCarrier, log: Partial<QuestLog>, inventory = NOTHING, progression = FIGHTER, name = 'Tessaly'): void =>
      panel.render(carrier, { ...SHOWN, progression, dreamerName: name, quests: { active: [], done: [], bounties: [], ...log }, inventory });
    /** The list's lines, as a screen reader says them. */
    const lines = (): (string | null)[] => [...panel.root.querySelectorAll('.quest-line')].map((node) => node.getAttribute('aria-label'));
    const open = (id: QuestId): void => panel.root.querySelector<HTMLButtonElement>(`.quest-line[data-quest="${id}"]`)!.click();
    /** The title of the quest whose page is open. */
    const page = (): string | null | undefined => panel.root.querySelector('.quest-page__title')?.textContent;
    /** What stands over its story. */
    const head = (): string => readOut(panel.root.querySelector('.quest-page__head'));
    /** What scrolls, and what stands under it out of the scroll. */
    const body = (): string => readOut(panel.root.querySelector('.service-body'));
    const foot = (): string => readOut(panel.root.querySelector('.service-foot:not(.hidden)'));
    return { panel, render, holding, reading, calls, clock, npc, buttons, press, text, quest, lines, open, page, head, body, foot };
  }

  beforeEach(() => setLocale('en'));

  it('is hidden with no carrier', () => {
    const p = mount();
    p.render(undefined, NONE);
    expect(p.panel.root.classList.contains('hidden')).toBe(true);
  });

  it('offers a dreamer with no role the trial, with what it asks and the condition it is held under', () => {
    const p = mount();
    p.render(p.npc('healerMaster', 'npc:EdariaHealerHall/sana', 'Sana'), NONE);
    expect(p.panel.root.classList.contains('hidden')).toBe(false);
    expect(p.panel.root.querySelector('h1')?.textContent).toBe('Sana');
    expect(p.text()).toContain('Master of the Healers');
    expect(p.text()).toContain('Passing it commits you to nothing');
    expect(p.text()).toContain('Walk to the Bee Fields and come back.');
    expect(p.text()).toContain('You cannot strike while you hold this quest.');
    // What it asks and its button stay in view under the body, as on a quest's page.
    expect(p.foot()).toBe(
      `Walk to the Bee Fields and come back.You cannot strike while you hold this quest.Reward: ${experienceOf('healer-trial')}Ask for the trial`,
    );
    p.press('Ask for the trial');
    p.press('Close');
    expect(p.calls).toEqual(['accept:healer-trial', 'close']);
  });

  /** The shell renders on every `energy` frame, and a button replaced under a held pointer never gets its click. */
  it('keeps its controls across a render that changed nothing, and replaces them when the quests or the NPC did', () => {
    const p = mount();
    const progression = NONE;
    const control = (): Element | null => p.panel.root.querySelector('.service-foot button');

    p.render(p.npc('fighterMaster'), progression);
    const first = control();
    p.render(p.npc('fighterMaster'), progression);
    expect(control()).toBe(first);
    // With no talent to reset, a master reads only whether a trial's reward has a place to go, so a bounty landing in the purse leaves the panel standing.
    p.render(p.npc('fighterMaster'), progression, carrying({ coins: 5 }));
    expect(control()).toBe(first);

    p.holding(p.npc('fighterMaster'), progression, 'fighter-trial', [1]);
    expect(control()?.textContent).toBe('Not yet');

    p.render(p.npc('healerMaster', 'npc:EdariaHealerHall/sana', 'Sana'), progression);
    const asked = control();
    expect(asked?.textContent).toBe('Ask for the trial');
    // Another master, with nothing else changed.
    p.render(p.npc('fighterMaster'), progression);
    expect(p.panel.root.querySelector('h1')?.textContent).toBe('Pugnax');
    expect(p.text()).toContain('Master of the Fighters');
    p.render(p.npc('healerMaster', 'npc:EdariaHealerHall/sana', 'Sana'), progression);
    p.render(undefined, progression);
    p.render(p.npc('healerMaster', 'npc:EdariaHealerHall/sana', 'Sana'), progression);
    expect(control()).not.toBe(asked);
    expect(p.buttons()).toEqual(['Ask for the trial', 'Close']);
  });

  it("opens each carrier's panel at its top, and keeps the place of one being read as what it says changes", () => {
    const p = mount();
    const body = p.panel.root.querySelector('.service-body')!;
    const sana = p.npc('healerMaster', 'npc:EdariaHealerHall/sana', 'Sana');
    p.render(p.npc('fighterMaster'), NONE);
    body.scrollTop = 200;
    p.holding(p.npc('fighterMaster'), NONE, 'fighter-trial', [0]);
    expect(body.scrollTop).toBe(200);
    p.render(sana, NONE);
    expect(body.scrollTop).toBe(0);
    body.scrollTop = 200;
    p.render(undefined, NONE);
    p.render(sana, NONE);
    expect(body.scrollTop).toBe(0);
  });

  it('shows a trial under way with its progress, and no way to give it up', () => {
    const p = mount();
    p.holding(p.npc('fighterMaster'), NONE, 'fighter-trial', [0]);
    expect(p.text()).toContain('Your trial');
    expect(p.text()).toContain('Drive off a nightmare. 0 of 1');
    expect(p.buttons()).toEqual(['Close']);
    expect(p.foot()).toBe(`Drive off a nightmare. 0 of 1Reward: ${experienceOf('fighter-trial')}`);
  });

  it("offers the Mystic's trial and counts the places found without naming one", () => {
    const p = mount();
    const tacita = p.npc('mysticMaster', 'npc:EdariaMysticTower/tacita', 'Tacita');
    p.render(tacita, NONE);
    expect(p.text()).toContain('Master of the Mystics');
    expect(p.panel.root.querySelectorAll('.service-foot p.form-note')).toHaveLength(1);
    expect(p.text()).toContain('Find the hidden places Tacita speaks of.');
    expect(p.buttons()).toEqual(['Ask for the trial', 'Close']);

    p.holding(tacita, NONE, 'mystic-trial', [1, 0, 1]);
    expect(p.text()).toContain('Find the hidden places Tacita speaks of. 2 of 3');
    expect(p.text()).not.toMatch(/Meadow|Wood/);
    expect(p.buttons()).toEqual(['Close']);

    p.holding(tacita, NONE, 'mystic-trial', [1, 1, 1]);
    expect(p.buttons()).toEqual(['Not yet', 'Become a Mystic', 'Close']);
  });

  it("holds back the role while the trial's reward has nowhere to go, as the master does", () => {
    const p = mount();
    const sana = p.npc('healerMaster', 'npc:EdariaHealerHall/sana', 'Sana');
    const fullBag = Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxBagItems }, (_, index) => item('cap', `cap-${index}`));
    p.holding(sana, NONE, 'healer-trial', [1], carrying({ worn: [item('buckler')], bag: fullBag }));
    expect(p.text()).toContain('Your bag is full. Make room in it before you accept.');
    expect(p.buttons()).toEqual(['Not yet', 'Become a Healer (disabled)', 'Close']);
    p.holding(sana, NONE, 'healer-trial', [1], carrying({ bag: fullBag }));
    expect(p.text()).not.toContain('Your bag is full.');
    expect(p.buttons()).toEqual(['Not yet', 'Become a Healer', 'Close']);
    p.holding(p.npc('fighterMaster'), NONE, 'fighter-trial', [1], carrying({ worn: [item('buckler')], bag: fullBag }));
    expect(p.buttons()).toEqual(['Not yet', 'Become a Fighter', 'Close']);
  });

  it('asks a dreamer who passed the trial before making them the role for good', () => {
    const p = mount();
    p.holding(p.npc('fighterMaster'), NONE, 'fighter-trial', [1]);
    expect(p.text()).toContain('Become a Fighter?');
    expect(p.text()).toContain('for good');
    expect(p.buttons()).toEqual(['Not yet', 'Become a Fighter', 'Close']);
    p.press('Not yet');
    p.press('Become a Fighter');
    expect(p.calls).toEqual(['close', 'turnIn:fighter-trial']);
  });

  it('grays out taking a quest on while the quest log is full, and says why', () => {
    const p = mount();
    const full = {
      active: Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxActiveQuests }, () => ({ questId: 'drawing-back-task' as const, progress: [0] })),
      done: [],
      bounties: [],
    };
    p.panel.render(p.npc('fighterMaster'), { ...SHOWN, quests: full });
    expect(p.text()).toContain('Your quest log is full. Give up a quest to take this one.');
    expect(p.buttons()).toEqual(['Ask for the trial (disabled)', 'Close']);
  });

  it("tells a dreamer on the other master's trial that they hold one, and that it is given up in the quest log", () => {
    const p = mount();
    p.holding(p.npc('fighterMaster'), NONE, 'healer-trial', [1]);
    expect(p.body()).toBe("You hold another master's trial. One trial at a time. You can give it up in your quest log.");
    expect(p.buttons()).toEqual(['Close']);
  });

  it('offers a trial only at the carrier that gives it, and takes it in only at the one that takes it, as the server judges both', () => {
    const p = mount();
    // A second master of the Fighters: the trial is Pugnax's, by his id.
    const other = p.npc('fighterMaster', 'npc:Meadow/drillmaster', 'Drillmaster');
    p.render(other, NONE);
    expect(p.text()).toContain('Drive off a nightmare.');
    expect(p.buttons()).toEqual(['Close']);
    p.holding(other, NONE, 'fighter-trial', [1]);
    expect(p.buttons()).toEqual(['Close']);
  });

  it('refuses a dreamer of the other role', () => {
    const p = mount();
    p.render(p.npc('fighterMaster'), { ...NONE, role: 'healer', talents: [{ talentId: 'touch', rank: 1 }] });
    expect(p.text()).toContain('You are a Healer. Pugnax has nothing to teach you.');
    expect(p.buttons()).toEqual(['Close']);
  });

  it('offers a dreamer of its role to take back the talent points they spent, once they spent any, and keeps that offer across a render that changed nothing', () => {
    const p = mount();
    const fighter = (talents: ProgressionMessage['talents']): ProgressionMessage => ({
      ...NO_PROGRESSION_MESSAGE,
      level: 4,
      experience: 0,
      role: 'fighter',
      talents,
    });
    // The trial's free rank of Strike is no point spent.
    p.render(p.npc('fighterMaster'), fighter([{ talentId: 'strike', rank: 1 }]));
    expect(p.text()).toContain('Each level from 2 gives you a talent point. For 200c, Pugnax takes back every point you spent.');
    expect(p.buttons()).toEqual(['Three Without a Fall', 'A Word for Verna', 'Close']);

    const spent = fighter([
      { talentId: 'strike', rank: 2 },
      { talentId: 'guard', rank: 1 },
    ]);
    p.render(p.npc('fighterMaster'), spent, carrying({ coins: 200 }));
    const before = [...p.panel.root.querySelectorAll('*')];
    p.render(p.npc('fighterMaster'), spent, carrying({ coins: 200 }));
    expectSameElements([...p.panel.root.querySelectorAll('*')], before);
    expect(p.buttons()).toEqual(['Three Without a Fall', 'A Word for Verna', 'Reset talents for 200c', 'Close']);
    p.press('Reset talents for 200c');
    expect(p.calls).toEqual(['resetTalents']);
  });

  it('offers a dreamer of its role its two paths from level 10, the one in use marked, and the reset of both trees in use', () => {
    const p = mount();
    const fighter = (level: number, spec: Spec | undefined, talents: Record<string, number>): ProgressionMessage => ({
      ...NO_PROGRESSION_MESSAGE,
      level,
      experience: 0,
      role: 'fighter',
      ...(spec === undefined ? {} : { spec }),
      talents: Object.entries(talents).map(([talentId, rank]) => ({ talentId, rank })),
    });
    const paths = (): string[] => [...p.panel.root.querySelectorAll('[data-path]')].map((row) => row.textContent ?? '');
    p.render(p.npc('fighterMaster'), fighter(7, undefined, { strike: 1 }));
    expect(p.text()).toContain('Choose your pathFrom level 10 you can fight in one of two ways. You are level 7.');
    expect(paths().map((row) => row.split('.')[0])).toEqual(['ShieldbearerStand in front with a shield', 'TwinbladeFight with a weapon in each hand']);
    expect(p.buttons().filter((label) => label.startsWith('Become'))).toEqual([]);

    p.render(p.npc('fighterMaster'), fighter(10, undefined, { strike: 1 }));
    expect(p.text()).toContain('You can fight in one of two ways. 1 talent point waits for your choice, and you can change paths here for free.');
    p.press('Become a Twinblade');
    expect(p.calls).toEqual(['chooseSpec:fighter-blades']);

    // On the path of two weapons, with the other's talents kept and a second sword worn.
    const twinblade = fighter(14, 'fighter-blades', { strike: 2, guard: 1, 'alternating-hands': 2, 'broad-wall': 1 });
    const swords = carrying({ worn: [item('sword', 'sword-1'), item('sword', 'sword-2')], spec: 'fighter-blades' });
    p.render(p.npc('fighterMaster'), twinblade, swords);
    expect(p.text()).toContain('Your pathYou can change paths here for free. Each path keeps its own talents and slots.');
    expect(paths()[0]).toContain('You have 1 point spent here.');
    expect(paths()[1]).toContain('Your path');
    expect(p.text()).toContain('Take back all 4 points you spent as a Fighter and a Twinblade, to spend them anew.Your Shieldbearer talents stay.');
    expect(p.buttons().filter((label) => label.startsWith('Become'))).toEqual(['Become a Shieldbearer']);

    const full = carrying({
      worn: [item('sword', 'sword-1'), item('sword', 'sword-2')],
      bag: Array.from({ length: 24 }, (_, place) => item('cap', `cap-${place}`)),
      spec: 'fighter-blades',
    });
    p.render(p.npc('fighterMaster'), twinblade, full);
    expect(paths()[0]).toContain('Your bag is full. A Shieldbearer cannot wear the Short Sword in your off hand. Make room for it first.');
    expect(p.buttons().filter((label) => label.startsWith('Become'))).toEqual(['Become a Shieldbearer (disabled)']);

    p.panel.render(p.npc('fighterMaster'), { ...SHOWN, progression: twinblade, inventory: swords, inFight: true });
    expect(paths()[0]).toContain('Not while a nightmare fights you.');
    expect(p.buttons().filter((label) => label.startsWith('Become') || label.startsWith('Reset'))).toEqual([
      'Become a Shieldbearer (disabled)',
      'Reset talents for 700c (disabled)',
    ]);
  });

  it('shows a dreamer of its role its two paths, then the quests it gives and takes, then the way to take their points back', () => {
    const p = mount();
    const fighter: ProgressionMessage = { ...NONE, role: 'fighter', talents: [{ talentId: 'strike', rank: 2 }] };
    p.holding(p.npc('fighterMaster'), fighter, 'follow-through-task', [1]);
    const parts = [...p.panel.root.querySelectorAll('.service-body :is([data-path], [data-quest], button)')].map(
      (node) => node.getAttribute('data-path') ?? node.getAttribute('data-quest') ?? node.textContent,
    );
    expect(parts).toEqual(['fighter-tank', 'fighter-blades', 'follow-through-task', 'word-for-memor-fighter', 'Reset talents50']);
  });

  it("offers a master's task as any quest it gives, saying what it asks", () => {
    const p = mount();
    p.render(p.npc('fighterMaster'), { ...NONE, role: 'fighter', talents: [{ talentId: 'strike', rank: 1 }] });
    p.open('follow-through-task');
    expect(p.foot()).toContain('Drive off 3 nightmares.Falling starts the count over.');
  });

  it('renders in German', () => {
    setLocale('de');
    const p = mount();
    p.render(p.npc('fighterMaster'), { ...NONE, role: 'fighter', talents: [{ talentId: 'strike', rank: 2 }] });
    expect(p.text()).toContain('Nimm den 1 Punkt zurück, den du als Kämpfer vergeben hast, um ihn neu zu vergeben.Dir fehlen 50c.');
    expect(p.buttons()).toContain('Talente für 50c zurücksetzen (disabled)');
  });

  it("opens an NPC's portrait on a mouse alone, and none for a fixture", () => {
    const shows = (coarse: boolean, carrier: ServiceCarrier): boolean => {
      const p = mount({ coarse });
      p.render(carrier, NONE);
      return p.panel.portrait.closest('.hidden') === null;
    };
    const npc = clientEntity({ id: 'npc:EdariaFighterHall/pugnax', kind: 'npc', name: 'Pugnax', service: 'fighterMaster' });
    const board: ServiceCarrier = { id: 'fixture:EdariaSquare/fixture-1', name: undefined, position: { x: 0, z: 0 }, service: 'bountyBoard' };
    expect([shows(false, npc), shows(true, npc), shows(false, board)]).toEqual([true, false, false]);
  });

  describe('of a carrier of quests alone', () => {
    const LIBUS = 'npc:EdariaLibrary/libus';
    const MEMOR = 'npc:Graveyard/memor';
    const libus = () => clientEntity({ id: LIBUS, kind: 'npc', name: 'Libus' });
    const memor = () => clientEntity({ id: MEMOR, kind: 'npc', name: 'Memor' });
    const verna = () => clientEntity({ id: 'npc:BlossomMeadow/verna', kind: 'npc', name: 'Verna' });

    it("offers Libus's errand under his name alone, with what it asks and pays, and takes it on", () => {
      const p = mount();
      p.render(libus(), NONE);
      expect(p.panel.root.classList.contains('hidden')).toBe(false);
      expect(p.panel.root.querySelector('h1')?.textContent).toBe('Libus');
      expect((p.panel.root.querySelector('.service-subtitle') as HTMLElement).classList.contains('hidden')).toBe(true);
      expect(p.page()).toBe("A Newcomer's Errand");
      expect(p.foot()).toBe(
        `Visit Mercus in his shop.Read the bounty board on the square.Meet Pugnax and Sana in their halls.Find the Mystics' tower on the square.Reward: 15c, ${experienceOf('newcomer-errand')}Take`,
      );
      expect(p.panel.root.querySelector(`button[aria-label="Take A Newcomer's Errand"]`)).not.toBeNull();
      p.press('Take');
      expect(p.calls).toEqual(['accept:newcomer-errand']);
    });

    it('shows the errand under way with its progress and no way to take it, then what it pays and its turn-in once done', () => {
      const p = mount();
      p.holding(libus(), NONE, 'newcomer-errand', [1, 0, 0, 0, 0]);
      expect(p.foot()).toBe(
        `Visit Mercus in his shop. 1 of 1Read the bounty board on the square. 0 of 1Meet Pugnax and Sana in their halls. 0 of 2Find the Mystics' tower on the square. 0 of 1Reward: 15c, ${experienceOf('newcomer-errand')}`,
      );
      expect(p.buttons()).toEqual(['Close']);
      p.holding(libus(), NONE, 'newcomer-errand', [1, 1, 1, 1, 1]);
      expect(p.foot()).toBe(`Reward: 15c, ${experienceOf('newcomer-errand')}Turn in`);
      p.press('Turn in');
      expect(p.calls).toEqual(['turnIn:newcomer-errand']);
    });

    it('takes in a quest given elsewhere under the name of the master who gave it, counting the visit asking there makes', () => {
      const p = mount();
      // Its one objective is a visit to Verna, which the turn-in counts first.
      p.holding(verna(), { ...NONE, role: 'fighter' }, 'word-for-memor-fighter', [0]);
      p.open('word-for-memor-fighter');
      expect(p.head()).toBe('A Word for VernaGiven by Pugnax');
      p.press('Turn in');
      expect(p.calls).toEqual(['turnIn:word-for-memor-fighter']);
    });

    it('says at the giver of a quest turned in elsewhere where that is, before it is taken, under way, and done', () => {
      const p = mount();
      const pomaria = clientEntity({ id: 'npc:Orchards/pomaria', kind: 'npc', name: 'Pomaria' });
      const done: QuestId[] = [
        'a-word-to-the-orchards',
        'crows-in-the-rows',
        'the-one-with-your-name',
        'the-swollen-comb',
        'a-hat-they-respect',
        'twelve-at-table',
        'silverbeak',
        'the-empty-chair',
        'half-remembered',
        'the-queen-in-the-comb',
      ];
      const turnIn = (): (string | undefined)[] => {
        const line = [...p.panel.root.querySelectorAll('.service-foot p')].find((node) => node.textContent.startsWith('Turn it in'));
        return [line?.textContent, line?.className];
      };
      p.reading(pomaria, { done });
      expect([turnIn(), p.buttons()]).toEqual([
        ['Turn it in to Rivus.', 'form-note'],
        ['Take', 'Close'],
      ]);
      const held = (count: number) => ({ active: [{ questId: 'what-the-thaw-carries' as const, progress: [count] }], done });
      p.render(undefined, FIGHTER);
      p.reading(pomaria, held(2));
      expect([turnIn(), p.buttons()]).toEqual([['Turn it in to Rivus.', 'form-note'], ['Close']]);
      p.reading(pomaria, held(5));
      expect([turnIn(), p.buttons()]).toEqual([['Turn it in to Rivus.', 'quest-card__return'], ['Close']]);
    });

    it('puts a quest to turn in above one still under way that was taken first', () => {
      const p = mount();
      const active = [
        { questId: 'the-first-green' as const, progress: questOf('the-first-green').objectives.map(() => 0) },
        { questId: 'word-for-memor-fighter' as const, progress: [0] },
      ];
      p.panel.render(verna(), { ...SHOWN, progression: { ...NONE, role: 'fighter' }, quests: { active, done: [], bounties: [] } });
      const rows = [...p.panel.root.querySelectorAll('[data-quest]')].map((row) => row.getAttribute('data-quest'));
      expect(rows).toEqual(['word-for-memor-fighter', 'the-first-green']);
    });

    it('takes in a quest held at every carrier of the service its turn-in names', () => {
      const p = mount();
      const graves = questOf('restless-graves');
      const turnIn = graves.turnIn;
      graves.turnIn = 'shopkeeper';
      try {
        const mercus = clientEntity({ id: 'npc:EdariaShop/mercus', kind: 'npc', name: 'Mercus', service: 'shopkeeper' });
        p.holding(mercus, NONE, 'restless-graves', [4]);
        expect(p.lines()).toEqual(['Restless Graves, Done']);
        p.open('restless-graves');
        expect(p.head()).toBe('Restless GravesGiven by Memor');
        expect(p.buttons()).toEqual(['Back', 'Turn in', 'Close']);
        p.holding(memor(), NONE, 'restless-graves', [4]);
        expect([p.page(), p.buttons()]).toEqual(['Restless Graves', ['Close']]);
      } finally {
        graves.turnIn = turnIn;
      }
    });

    it("offers Memor's chain one quest at a time, and grays out turning in one that pays gear while the bag is full", () => {
      const p = mount();
      p.render(memor(), NONE);
      expect(p.page()).toBe('Restless Graves');
      expect(p.foot()).toContain(`Reward: 60c, ${experienceOf('restless-graves')}Take`);
      p.render(undefined, NONE);
      const done = ['restless-graves', 'cracked-skulls'] as QuestId[];
      const fullBag = Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxBagItems }, (_, index) => item('cap', `cap-${index}`));
      p.panel.render(memor(), {
        ...SHOWN,
        quests: { active: [{ questId: 'into-the-crypt', progress: [1, 1] }], done, bounties: [] },
        inventory: carrying({ bag: fullBag }),
      });
      expect(p.foot()).toBe('Reward: 250c, 810 experience, a piece of gearYour bag is full. Make room in it before you turn this in.Turn in');
      expect(p.buttons()).toEqual(['Turn in (disabled)', 'Close']);
      p.panel.render(memor(), { ...SHOWN, quests: { active: [{ questId: 'into-the-crypt', progress: [1, 1] }], done, bounties: [] } });
      expect(p.buttons()).toEqual(['Turn in', 'Close']);
      // To a dreamer with a role, it pays a piece of that role's set.
      p.panel.render(memor(), {
        ...SHOWN,
        progression: { ...NONE, role: 'healer' },
        quests: { active: [{ questId: 'into-the-crypt', progress: [1, 1] }], done, bounties: [] },
      });
      expect(p.foot()).toContain("Reward: 250c, 810 experience, a piece of your role's set");
    });
  });

  describe("a quest's page", () => {
    const pomaria = clientEntity({ id: 'npc:Orchards/pomaria', kind: 'npc', name: 'Pomaria' });
    const lentus = clientEntity({ id: 'npc:Hive/lentus', kind: 'npc', name: 'Lentus' });
    /** Pomaria gives three quests to a dreamer who turned these in, and Lentus one. */
    const done: QuestId[] = [
      'newcomer-errand',
      'east-of-the-gate',
      'the-first-green',
      'a-word-to-the-orchards',
      'the-empty-chair',
      'moss-for-the-pipes',
      'the-one-who-sleeps',
      'the-sculptor',
      'wax-for-my-ears',
      'the-third-pillow',
    ];
    const comb = (golems: number) => ({ questId: 'the-swollen-comb' as const, progress: [6, golems] });
    const fullBag = carrying({ bag: Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxBagItems }, (_, index) => item('cap', `cap-${index}`)) });

    it('opens from its line in the list, tells the story to the dreamer by name over what it asks and pays, and goes back', () => {
      const p = mount();
      p.reading(pomaria, { done });
      const list = ['Crows in the Rows, New', 'The Swollen Comb, New', 'Half-Remembered, New'];
      expect([p.page(), p.lines(), p.foot()]).toEqual([undefined, list, '']);
      p.open('the-swollen-comb');
      expect([p.page(), p.lines()]).toEqual(['The Swollen Comb', []]);
      const story = questStory('the-swollen-comb', 'story', 'en', 'Tessaly');
      expect([...p.panel.root.querySelectorAll('.quest-story p')].map((node) => node.textContent)).toEqual(story.split('\n\n'));
      expect(p.foot()).toBe(
        `Drive off 6 Field Bees in the Bee Fields.Gather 2 Wax Cores from Wax Golems.Reward: 60c, ${experienceOf('the-swollen-comb')}BackTake`,
      );
      p.press('Back');
      expect([p.page(), p.lines(), p.foot()]).toEqual([undefined, list, '']);
      expect(p.calls).toEqual([]);
    });

    it('lists those to turn in, under way, and on offer, each by its standing and the mark its carrier wears for it', () => {
      const p = mount();
      p.reading(pomaria, { active: [{ questId: 'crows-in-the-rows', progress: [4] }, comb(2)], done });
      expect(p.lines()).toEqual(['The Swollen Comb, Done', 'Crows in the Rows, 4 of 6', 'Half-Remembered, New']);
      expect([...p.panel.root.querySelectorAll('.quest-line__standing')].map((node) => node.textContent)).toEqual(['Done', '4 of 6']);
      const marks = [...p.panel.root.querySelectorAll('.quest-mark')].map((node) => [
        node.getAttribute('src'),
        node.classList.contains('quest-mark--colorless'),
      ]);
      expect(marks).toEqual([
        ['/assets/UI/Kit/quest-ready.png', false],
        ['/assets/UI/Kit/quest-ready.png', true],
        ['/assets/UI/Kit/quest-offer.png', false],
      ]);
      p.reading(pomaria, { active: [comb(1)], done });
      expect(p.lines()[0]).toBe('The Swollen Comb, 1 of 2 steps');
    });

    it('says how far one under way has come with no way to take it, and the closing words, what it pays, and the turn-in once it is done', () => {
      const p = mount();
      p.reading(pomaria, { active: [comb(1)], done });
      p.open('the-swollen-comb');
      expect(p.body()).toContain('That hum used to stop at dusk.');
      expect(p.foot()).toBe(
        `Drive off 6 Field Bees in the Bee Fields. 6 of 6Gather 2 Wax Cores from Wax Golems. 1 of 2Reward: 60c, ${experienceOf('the-swollen-comb')}Back`,
      );
      p.reading(pomaria, { active: [comb(2)], done });
      expect(p.body()).toBe(`The Swollen Comb${questStory('the-swollen-comb', 'closing', 'en', 'Tessaly')}`);
      expect(p.foot()).toBe(`Reward: 60c, ${experienceOf('the-swollen-comb')}BackTurn in`);
      p.press('Turn in');
      expect(p.calls).toEqual(['turnIn:the-swollen-comb']);
    });

    it('says the bag has no room for the item a quest done pays, and grays out its turn-in until there is', () => {
      const p = mount();
      const log = { active: [{ questId: 'half-remembered' as const, progress: [1, 1, 1] }], done };
      p.reading(pomaria, log, fullBag);
      p.open('half-remembered');
      expect(p.foot()).toContain('Your bag is full. Make room in it before you turn this in.');
      expect(p.buttons()).toEqual(['Back', 'Turn in (disabled)', 'Close']);
      p.reading(pomaria, log);
      expect([p.page(), p.buttons()]).toEqual(['Half-Remembered', ['Back', 'Turn in', 'Close']]);
    });

    it('goes back to the list once its quest is taken, turned in, or no longer offered, and stays while the server refuses', () => {
      const p = mount();
      p.reading(pomaria, { done });
      p.open('the-swollen-comb');
      p.press('Take');
      p.reading(pomaria, { done: [...done] });
      expect(p.page()).toBe('The Swollen Comb');
      p.reading(pomaria, { active: [comb(0)], done });
      expect(p.lines()).toEqual(['The Swollen Comb, 1 of 2 steps', 'Crows in the Rows, New', 'Half-Remembered, New']);
      p.reading(pomaria, { active: [comb(2)], done });
      p.open('the-swollen-comb');
      p.reading(pomaria, { done: [...done, 'the-swollen-comb'] });
      expect(p.lines()).toEqual(['Crows in the Rows, New', 'Half-Remembered, New']);
      p.open('crows-in-the-rows');
      p.reading(pomaria, { done: [...done, 'the-swollen-comb', 'crows-in-the-rows'] });
      expect([p.page(), p.calls]).toEqual([undefined, ['accept:the-swollen-comb']]);
    });

    it('is all there is of a carrier with one quest and nothing else: open at once, with no Back, and the panel ends with it', () => {
      const p = mount();
      p.reading(lentus, { done });
      expect([p.page(), p.buttons(), p.panel.back()]).toEqual(['Comb by Comb', ['Take', 'Close'], false]);
      p.reading(lentus, { active: [{ questId: 'comb-by-comb', progress: [0] }], done });
      expect(p.calls).toEqual(['settled']);
      p.render(undefined, FIGHTER);
      p.calls.length = 0;
      p.reading(lentus, { active: [{ questId: 'comb-by-comb', progress: [8] }], done });
      expect([p.page(), p.buttons()]).toEqual(['Comb by Comb', ['Turn in', 'Close']]);
      p.reading(lentus, { done: [...done, 'comb-by-comb'] });
      expect(p.calls).toEqual(['settled']);
    });

    it("leaves a keeper's bounties, and a master's paths and Reset, in reach: a Mystic's one quest at Tacita stands in the list", () => {
      const p = mount();
      const memor = clientEntity({ id: KEEPERS['Barrow']!, kind: 'npc', name: 'Memor' });
      const bounty: Bounty = { day: 3, land: 'Barrow', monsterKind: 'ghost', objective: 'driveOff', count: 6, reward: { coins: 72 } };
      p.reading(memor, { bounties: [bounty] });
      expect([p.lines(), p.quest(bountyIdOf(bounty))]).toEqual([['Restless Graves, New'], expect.stringContaining('Drive off 6 Ghosts')]);
      p.open('restless-graves');
      expect(p.buttons()).toEqual(['Back', 'Take', 'Close']);

      const tacita = p.npc('mysticMaster', 'npc:EdariaMysticTower/tacita', 'Tacita');
      const mystic: ProgressionMessage = { ...NONE, level: 12, role: 'mystic', spec: 'mystic-shadow', talents: [{ talentId: 'dream-bolt', rank: 2 }] };
      p.reading(tacita, {}, NOTHING, mystic);
      const parts = (): number[] => [
        p.panel.root.querySelectorAll('[data-path]').length,
        p.buttons().filter((label) => label.startsWith('Reset talents')).length,
      ];
      expect([p.lines(), parts()]).toEqual([['A Word for Verna, New'], [2, 1]]);
      p.open('word-for-memor-mystic');
      expect([p.buttons(), parts()]).toEqual([
        ['Back', 'Take', 'Close'],
        [0, 0],
      ]);
      p.reading(tacita, { active: [{ questId: 'word-for-memor-mystic', progress: [0] }] }, NOTHING, mystic);
      expect([p.lines(), parts(), p.calls]).toEqual([['A Word for Verna, 0 of 1'], [2, 1], []]);
    });

    it('keeps its buttons across a render that changes nothing it says, a frame of other quests and experience included', () => {
      const p = mount();
      p.reading(pomaria, { done });
      const lines = [...p.panel.root.querySelectorAll('*')];
      p.panel.render(pomaria, { ...SHOWN, progression: FIGHTER, quests: { active: [], done, bounties: [] } });
      p.open('the-swollen-comb');
      expect([...p.panel.root.querySelectorAll('*')]).not.toEqual(lines);
      const before = [...p.panel.root.querySelectorAll('*')];
      const other = { questId: 'crows-in-the-rows' as const, progress: [3] };
      p.reading(pomaria, { active: [other], done }, carrying({ coins: 5 }), { ...FIGHTER, experience: 40 });
      expectSameElements([...p.panel.root.querySelectorAll('*')], before);
    });

    it('opens at its top, and the list comes back where it was', () => {
      const p = mount();
      const body = p.panel.root.querySelector('.service-body')!;
      p.reading(pomaria, { done });
      body.scrollTop = 120;
      p.open('crows-in-the-rows');
      expect(body.scrollTop).toBe(0);
      body.scrollTop = 60;
      p.press('Back');
      expect(body.scrollTop).toBe(120);
      p.open('crows-in-the-rows');
      p.reading(lentus, { done });
      p.reading(pomaria, { done });
      expect([p.page(), body.scrollTop]).toEqual([undefined, 0]);
    });

    it('hands the keyboard to its button and back to the line, and takes it from the world for neither', () => {
      const p = mount();
      document.body.append(p.panel.root);
      const focused = (): string | null | undefined => document.activeElement?.getAttribute('aria-label');
      p.reading(pomaria, { done });
      p.open('half-remembered');
      expect(document.activeElement).toBe(document.body);
      p.press('Back');
      expect(document.activeElement).toBe(document.body);
      p.panel.root.querySelector<HTMLElement>('.quest-line[data-quest="half-remembered"]')!.focus();
      p.open('half-remembered');
      expect(focused()).toBe('Take Half-Remembered');
      expect(document.getElementById(document.activeElement!.getAttribute('aria-describedby')!)!.textContent).toContain('Stand in each of them, Tessaly.');
      p.panel.back();
      expect(focused()).toBe('Half-Remembered, New');
      p.panel.root.remove();
    });

    it('tells a story in German', () => {
      const p = mount();
      setLocale('de');
      p.reading(lentus, { done });
      expect(p.body()).toBe(`Wabe um Wabe${questStory('comb-by-comb', 'story', 'de', 'Tessaly').replace('\n\n', '')}`);
    });
  });

  describe('of the bounty board', () => {
    const board = (): ServiceCarrier => ({ id: 'fixture:EdariaSquare/fixture-1', name: undefined, position: { x: 18.15, z: 18.1 }, service: 'bountyBoard' });
    const ARENA: Bounty = { day: 3, land: 'EdariaArena', monsterKind: 'ghost', objective: 'driveOff', count: 6, reward: { coins: 72, gear: 1 } };
    const GRAVES: Bounty = { day: 3, land: 'Graveyard', monsterKind: 'skeleton-warrior', objective: 'collect', count: 4, reward: { coins: 120, gear: 3 } };
    /** The board shown to a dreamer whose bounties of the day are `bounties`. */
    const show = (p: ReturnType<typeof mount>, quests: QuestLog, bounties: Bounty[] = [ARENA, GRAVES], inventory = NOTHING): void =>
      p.panel.render(board(), { ...SHOWN, quests: { ...quests, bounties }, inventory });
    const held = (bounty: Bounty, count: number) => ({ questId: bountyIdOf(bounty), progress: [count], definition: bounty });

    it('opens under its service as its title, and says so when it has no bounties', () => {
      const p = mount();
      p.render(board(), NONE);
      expect(p.panel.root.classList.contains('hidden')).toBe(false);
      expect(p.panel.root.querySelector('h1')?.textContent).toBe('Bounty board');
      expect(p.panel.root.getAttribute('aria-label')).toBe('Bounty board');
      expect((p.panel.root.querySelector('.service-subtitle') as HTMLElement).classList.contains('hidden')).toBe(true);
      expect(p.text()).toContain('No bounties today.');
    });

    it("lists the dreamer's bounties of the day by their land with what each asks and pays, and takes one", () => {
      const p = mount();
      show(p, NO_QUESTS);
      expect(p.quest(bountyIdOf(ARENA))).toBe('Drive off 6 GhostsArenaReward: 72c, 173 experience, a magic itemTake');
      expect(p.quest(bountyIdOf(GRAVES))).toContain('Gather 4 Cracked Skulls from Skeleton WarriorsGraveyard');
      expect(p.panel.root.querySelector('.service-heading')).toBeNull();
      expect(p.panel.root.querySelector('button[aria-label="Take Bounty: Graveyard. Gather 4 Cracked Skulls from Skeleton Warriors."]')).not.toBeNull();
      p.press('Take');
      expect(p.calls).toEqual([`accept:${bountyIdOf(ARENA)}`]);
    });

    it('shows one taken with how far it has come, one done with its turn-in, grayed out while the bag is full, and one turned in as such', () => {
      const p = mount();
      show(p, { active: [held(ARENA, 2)], done: [bountyIdOf(GRAVES)], bounties: [] });
      expect(p.quest(bountyIdOf(ARENA))).toBe('Drive off 6 GhostsArena 2 of 6Reward: 72c, 173 experience, a magic item');
      expect(p.quest(bountyIdOf(GRAVES))).toBe('Gather 4 Cracked Skulls from Skeleton WarriorsGraveyardTurned in');
      expect(p.buttons()).toEqual(['Close']);

      const fullBag = Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxBagItems }, (_, index) => item('cap', `cap-${index}`));
      show(p, { active: [held(ARENA, 6)], done: [], bounties: [] }, [ARENA, GRAVES], carrying({ bag: fullBag }));
      expect(p.quest(bountyIdOf(ARENA))).toContain('Your bag is full. Make room in it before you turn this in.');
      expect(p.buttons()).toEqual(['Turn in (disabled)', 'Take', 'Close']);
      show(p, { active: [held(ARENA, 6)], done: [], bounties: [] });
      expect(p.panel.root.querySelector('button[aria-label="Turn in Bounty: Arena. Drive off 6 Ghosts."]')).not.toBeNull();
      p.press('Turn in');
      expect(p.calls).toEqual([`turnIn:${bountyIdOf(ARENA)}`]);
    });

    it('says how long until the board turns, moving with time under the same buttons, and that every bounty held runs out then', () => {
      const wall = { now: boardTurnsAt(3) - 5 * 60 * 60 * 1000 };
      const p = mount({ wall });
      show(p, NO_QUESTS);
      expect(p.text()).toContain('New bounties in 5 h');
      expect(p.text()).toContain('Any bounty you hold runs out then, done or not.');
      const before = [...p.panel.root.querySelectorAll('*')];
      wall.now = boardTurnsAt(3) - 40 * 60 * 1000 - 1;
      p.panel.tick();
      expect(p.text()).toContain('New bounties in 40 min');
      expectSameElements([...p.panel.root.querySelectorAll('*')], before);
    });

    it('stands on the board and in the Quest log under its own sentence, over its land, with a picture of what it asks for', () => {
      /** What a quest is headed by, and its picture. */
      const headed = (list: ParentNode, id: string): (string | null | undefined)[] => {
        const card = list.querySelector(`[data-quest="${id}"]`);
        return [card?.querySelector('h3')?.textContent, card?.querySelector('.quest-picture')?.className, card?.querySelector('img')?.getAttribute('src')];
      };
      const log = new QuestLogList(
        () => {},
        () => {},
        (id) => id,
        () => {},
      );
      const quests: QuestLog = { active: [held(ARENA, 2), held(GRAVES, 0)], done: [], bounties: [] };
      log.render(quests, 1, undefined, 0);
      const p = mount();
      show(p, quests);
      for (const list of [p.panel.root, element('div', { children: log.nodes })]) {
        expect(headed(list, bountyIdOf(ARENA))).toEqual(['Drive off 6 Ghosts', 'quest-picture quest-picture--ring', '/assets/UI/Nightmares/ghost.png']);
        expect(headed(list, bountyIdOf(GRAVES))).toEqual([
          'Gather 4 Cracked Skulls from Skeleton Warriors',
          'quest-picture quest-picture--square',
          '/assets/UI/Trophies/skeleton-warrior.png',
        ]);
      }
      const errand = { questId: 'newcomer-errand' as const, progress: QUESTS['newcomer-errand'].objectives.map(() => 0) };
      log.render({ active: [errand], done: [], bounties: [] }, 1, undefined, 0);
      expect(headed(element('div', { children: log.nodes }), errand.questId)).toEqual([
        "A Newcomer's Errand",
        'quest-picture quest-picture--ring',
        '/assets/UI/Persons/mercus.png',
      ]);
    });

    /** The panel's body as its headings and the bounties of its rows, in order. */
    const rows = (p: ReturnType<typeof mount>): string[] =>
      [...p.panel.root.querySelectorAll('.service-heading, [data-quest]')].map((node) => node.getAttribute('data-quest') ?? `# ${node.textContent}`);

    it('says how many of the three are taken, those held and those turned in, and when new ones come', () => {
      const p = mount();
      const CRYPT: Bounty = { ...GRAVES, land: 'GraveyardCrypt' };
      const three = [ARENA, GRAVES, CRYPT];
      const taken = (): string | null | undefined => p.panel.root.querySelector('.service-bounties__taken')?.textContent;
      show(p, NO_QUESTS, three);
      expect(taken()).toBe('0 of 3 taken today');
      show(p, { active: [held(GRAVES, 1)], done: [bountyIdOf(ARENA)], bounties: [] }, three);
      expect([taken(), p.buttons()]).toEqual(['2 of 3 taken today', ['Take', 'Close']]);
      show(p, { active: [held(GRAVES, 1), held(CRYPT, 4)], done: [bountyIdOf(ARENA)], bounties: [] }, three);
      expect(taken()).toBe('3 of 3 taken today');
      expect(rows(p)).toEqual(three.map(bountyIdOf));
      show(p, { active: [], done: three.map(bountyIdOf), bounties: [] }, three);
      expect([taken(), p.buttons()]).toEqual(['3 of 3 taken today', ['Close']]);
      expect(p.text()).toContain('New bounties in ');
    });

    it('grays out taking one while the quest log is full, saying so', () => {
      const p = mount();
      const active = QUEST_IDS.slice(0, SOMNIO_PROTOCOL_CONSTANTS.maxActiveQuests).map((questId) => ({
        questId,
        progress: questOf(questId).objectives.map(() => 0),
      }));
      show(p, { active, done: [], bounties: [] });
      expect([p.buttons().filter((label) => label.startsWith('Take')), p.quest(bountyIdOf(ARENA))]).toEqual([
        ['Take (disabled)', 'Take (disabled)'],
        expect.stringContaining('Your quest log is full. Give up a quest to take this one.'),
      ]);
    });

    describe("of a land's keeper", () => {
      const BARROW: Bounty = { ...ARENA, land: 'Barrow' };
      const keeper = (id: string, name: string): ServiceCarrier => ({ id, name, position: { x: 0, z: 0 }, service: undefined });
      const memor = keeper(KEEPERS['Barrow']!, 'Memor');
      const libus = keeper(KEEPERS['Fen']!, 'Libus');
      const at = (p: ReturnType<typeof mount>, carrier: ServiceCarrier, quests: QuestLog): void =>
        p.panel.render(carrier, { ...SHOWN, quests: { ...quests, bounties: [ARENA, BARROW] } });

      it("offers its own land's bounty among its quests, and takes it in once done", () => {
        const p = mount();
        at(p, memor, NO_QUESTS);
        expect(rows(p)).toEqual(['# Quests', 'restless-graves', '# Bounties', bountyIdOf(BARROW)]);
        at(p, memor, { active: [held(BARROW, 6)], done: [], bounties: [] });
        expect(p.panel.root.querySelector('button[aria-label="Turn in Bounty: Barrow. Drive off 6 Ghosts."]')).not.toBeNull();
      });

      it('says when new ones come, and shows no bounties when none of the three is of its land', () => {
        const p = mount();
        at(p, memor, NO_QUESTS);
        expect(p.text()).toContain('New bounty in ');
        at(p, libus, NO_QUESTS);
        expect(rows(p).some((row) => row === '# Bounties' || row.startsWith('bounty:'))).toBe(false);
      });

      it('is named on the board beside its bounty before that is taken and while it is held', () => {
        const p = mount();
        show(p, NO_QUESTS, [ARENA, BARROW]);
        expect(p.quest(bountyIdOf(BARROW))).toContain('Turn the bounty in to Memor.Reward: 72c, 173 experience, a magic itemTake');
        expect(p.quest(bountyIdOf(ARENA))).not.toContain('Turn');
        show(p, { active: [held(BARROW, 2)], done: [], bounties: [] }, [ARENA, BARROW]);
        expect(p.quest(bountyIdOf(BARROW))).toContain('Turn the bounty in to Memor.Reward: 72c, 173 experience, a magic item');
      });

      it('is where a bounty of its land done is turned in: the board and a neighboring keeper offer no turn-in for it', () => {
        const p = mount();
        show(p, { active: [held(BARROW, 6)], done: [], bounties: [] }, [ARENA, BARROW]);
        expect(p.quest(bountyIdOf(BARROW))).toBe('Drive off 6 GhostsBarrow 6 of 6Turn the bounty in to Memor.Reward: 72c, 173 experience, a magic item');
        expect(p.buttons()).toEqual(['Take', 'Close']);
        at(p, libus, { active: [held(BARROW, 6)], done: [], bounties: [] });
        expect(p.quest(bountyIdOf(BARROW))).toBe('');
        expect(p.buttons().filter((label) => label.startsWith('Turn in'))).toEqual([]);
      });
    });

    it("keeps its elements, a done bounty's Turn in among them, while the progression and the log are unchanged", () => {
      const p = mount();
      const progression = NONE;
      const quests: QuestLog = { active: [held(ARENA, 6)], done: [], bounties: [ARENA, GRAVES] };
      p.panel.render(board(), { ...SHOWN, progression, quests });
      const before = [...p.panel.root.querySelectorAll('*')];
      expect(p.panel.root.querySelector(`[data-quest="${bountyIdOf(ARENA)}"] button`)?.textContent).toBe('Turn in');
      p.panel.render(board(), { ...SHOWN, progression, quests });
      expectSameElements([...p.panel.root.querySelectorAll('*')], before);
    });
  });

  describe('of the shopkeeper', () => {
    const mercus = () => clientEntity({ id: 'npc:EdariaShop/mercus', kind: 'npc', name: 'Mercus', service: 'shopkeeper' });
    /** What a row says in view beside its picture and its price. */
    const inView = (panel: ServicePanel, row: string): string =>
      [...panel.root.querySelectorAll(`${row} > :is(.ware-text, .ware-details)`)].map((node) => node.textContent).join('');
    const good = (panel: ServicePanel, id: string): string => inView(panel, `[data-good="${id}"]`);
    /** What a row's button is described by to a screen reader. */
    const described = (panel: ServicePanel, row: string): string | null | undefined =>
      panel.root.querySelector(`#${panel.root.querySelector(`${row} button`)?.getAttribute('aria-describedby')}`)?.textContent;
    const sold = (panel: ServicePanel): (string | null)[] => [...panel.root.querySelectorAll('[data-item]')].map((node) => node.getAttribute('data-item'));
    const sale = (panel: ServicePanel, id: string): string => inView(panel, `[data-item="${id}"]`);
    const rare: ItemInstance = { ...item('amulet', 'amulet-rare'), rarity: 'rare', affixes: [{ affixId: 'spirit', value: 6 }] };
    const wimple: ItemInstance = { id: 'wimple', baseId: 'cap', tier: 3, rarity: 'epic', affixes: [], line: 'healer', requiredLevel: 1 };

    /** Opens the tab of what Mercus holds to buy back. */
    const showBuyBack = (p: ReturnType<typeof mount>): void => p.panel.root.querySelectorAll<HTMLButtonElement>('.service-tabs [role="tab"]')[1]!.click();
    const gloves: ItemInstance = {
      ...item('gloves'),
      rarity: 'uncommon',
      affixes: [
        { affixId: 'health', value: 6 },
        { affixId: 'guard', value: 3 },
      ],
    };

    it("offers the day's goods, each by its name and its price, and lists no bag to sell from", () => {
      const p = mount();
      const goods = [item('dagger'), gloves];
      p.render(mercus(), FIGHTER, carrying({ coins: 500, bag: [item('cudgel'), rare] }), false, { goods });
      expect(p.text()).toContain('Shopkeeper');
      expect(p.text()).toContain('Mercus sells and repairs gear, and buys what you find.');
      const purse = p.panel.root.querySelector('.service-purse')!;
      expect([purse.textContent, purse.getAttribute('aria-label')]).toEqual(['500', 'Your purse']);
      expect(p.panel.root.querySelector('.service-body .service-purse')).toBeNull();
      expect(p.panel.root.querySelector('.goods-note')?.textContent).toBe('Picked for a level 5 FighterNew goods in 5 h');
      expect([good(p.panel, 'dagger-1'), good(p.panel, 'gloves-1')]).toEqual(['Dagger', 'Dispatch Gloves of the BulwarkYou need 250c more.']);
      expect(sold(p.panel)).toEqual([]);
      expect(p.panel.root.querySelector('[data-good="gloves-1"] button')?.textContent).toBe('750');
      expect(p.buttons()).toEqual(['Today', 'Buy back', 'Buy Dagger for 60c', 'Buy Dispatch Gloves of the Bulwark for 750c (disabled)', 'Close']);
      p.press('Buy Dagger for 60c');
      expect(p.calls).toEqual(['buy:dagger-1']);
    });

    it('says whom the goods are picked for before a role is taken, and shows none until they arrive', () => {
      const p = mount();
      p.render(mercus(), NONE, NOTHING);
      expect(p.panel.root.querySelector('.service-body')?.textContent).toBe('');
      p.render(mercus(), NONE, NOTHING, false, { goods: [item('cap')] });
      expect(p.panel.root.querySelector('.goods-note')?.textContent).toBe('Picked for level 1New goods in 5 h');
    });

    it('grays a good the purse falls short of under its name, as the purse changes with the panel open', () => {
      const p = mount();
      const goods = [item('dagger')];
      const shows = (coins: number) => {
        p.render(mercus(), NONE, carrying({ coins }), false, { goods });
        return [good(p.panel, 'dagger-1'), p.buttons().find((label) => label.startsWith('Buy Dagger'))];
      };
      expect(shows(60)).toEqual(['Dagger', 'Buy Dagger for 60c']);
      expect(shows(59)).toEqual(['DaggerYou need 1c more.', 'Buy Dagger for 60c (disabled)']);
    });

    it('repairs everything worn from its foot while anything worn has worn, and grays it with the coins missing', () => {
      const p = mount();
      const worn = (wear: number) => [{ ...item('sword'), wear }, item('cap'), item('amulet')];
      p.render(mercus(), NONE, carrying({ coins: 1500, worn: worn(40) }), false, { goods: [] });
      expect(p.foot()).toBe('Your gear is wornThe most worn piece has 60% left.Repair all60');
      p.press('Repair all for 60c');
      p.render(mercus(), NONE, carrying({ coins: 100, worn: worn(100) }), false, { goods: [] });
      expect([p.foot(), p.buttons()]).toEqual([
        'Some of your gear is worn outYou need 50c more.Repair all150',
        expect.arrayContaining(['Repair all for 150c (disabled)']),
      ]);
      p.render(mercus(), NONE, carrying({ coins: 100, worn: worn(0) }), false, { goods: [] });
      expect([p.foot(), p.calls]).toEqual(['', ['repair:all']]);
    });

    it("describes a row's button by all the item does, which only a pointer's tip shows, and says why it cannot be bought in view alone", () => {
      const p = mount();
      p.render(mercus(), NONE, carrying({ coins: 10 }), false, { goods: [item('dagger')], buyBack: [rare] });
      expect(described(p.panel, '[data-good="dagger-1"]')).toBe(
        "Common. Main hand. 7.5 damage a second. A swing every 0.8 s. 6 damage a swing. Your Balance keeps up, so you don't stumble.",
      );
      showBuyBack(p);
      expect(described(p.panel, '[data-item="amulet-rare"]')).toBe('Rare. Neck. +11 Spirit.');
    });

    it('lists what the dreamer sold, newest first, each to buy back under its name for what it fetched', () => {
      const p = mount();
      p.render(mercus(), NONE, carrying({ coins: 100 }), false, { buyBack: [rare, item('cudgel')] });
      expect(p.buttons().slice(0, 2)).toEqual(['Today', 'Buy back (2)']);
      showBuyBack(p);
      expect(sold(p.panel)).toEqual(['amulet-rare', 'cudgel-1']);
      expect(sale(p.panel, 'amulet-rare')).toBe('Wheat-Ear Pendant of Reverie');
      expect(p.panel.root.querySelector('[data-item="amulet-rare"] .ware-name')?.classList.contains('hud-rarity--rare')).toBe(true);
      expect(sale(p.panel, 'cudgel-1')).toBe('Cudgel');
      p.press('Buy back Wheat-Ear Pendant of Reverie for 50c');
      expect(p.calls).toEqual(['buyBack:amulet-rare']);
      p.render(mercus(), NONE, carrying({ coins: 100 }));
      expect(p.body()).toBe('What you sell can be bought back here for what you got.');
    });

    it('marks what is worn out or nearly so on its picture, and says how worn a sold item is, to a screen reader on a mouse and in its row on a finger', () => {
      const buyBack = [0, 20, 50, 100].map((condition) => ({ ...item('boots', `boots-${condition}`), wear: 100 - condition }));
      const says = ['Worn out. Adds nothing until it is repaired.', 'Nearly worn out: 20% left', 'Condition: 50%', undefined];
      for (const coarse of [false, true]) {
        const p = mount({ coarse });
        p.render(mercus(), NONE, carrying({ coins: 100 }), false, { buyBack });
        showBuyBack(p);
        const marks = buyBack.map(({ id }) => p.panel.root.querySelector(`[data-item="${id}"] .hud-item-wear`)?.className);
        expect(marks).toEqual(['hud-item-wear hud-item-wear--gone', 'hud-item-wear', undefined, undefined]);
        const told = buyBack.map(({ id }) => (coarse ? sale(p.panel, id) : described(p.panel, `[data-item="${id}"]`))!);
        expect(told.map((text) => says.find((line) => line !== undefined && text.includes(line)))).toEqual(says);
      }
    });

    it('drops the second half of a double press that lands on another button than the first, and takes any other press', () => {
      const p = mount();
      const cap = item('cap');
      const press = (label: string, x = 100): void => {
        const node = [...p.panel.root.querySelectorAll('button')].find((each) => (each.getAttribute('aria-label') ?? each.textContent) === label)!;
        node.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1, clientX: x, clientY: 200 }));
      };
      const show = (...buyBack: ItemInstance[]): void => p.render(mercus(), NONE, carrying({ coins: 500 }), false, { goods: [item('dagger')], buyBack });
      show(cap, item('cudgel'));
      showBuyBack(p);
      press('Buy back Courier Straw Hat for 12c');
      show(item('cudgel'));
      p.clock.now += 299;
      press('Buy back Cudgel for 1c');
      expect(p.calls).toEqual(['buyBack:cap-1']);
      p.clock.now += 1;
      press('Buy back Cudgel for 1c');
      expect(p.calls).toEqual(['buyBack:cap-1', 'buyBack:cudgel-1']);

      // A quick press at another spot counts, and so do two on the same button.
      press('Today', 400);
      press('Buy Dagger for 60c', 100);
      press('Buy Dagger for 60c', 100);
      expect(p.calls.slice(2)).toEqual(['buy:dagger-1', 'buy:dagger-1']);
    });

    it('opens on the goods of the day again, whichever tab showed as it closed', () => {
      const p = mount();
      const tab = () => p.panel.root.querySelector('.service-tabs [aria-selected="true"]')?.textContent;
      p.render(mercus(), NONE);
      showBuyBack(p);
      const before = tab();
      p.render(undefined, NONE);
      p.render(mercus(), NONE);
      expect([before, tab()]).toEqual(['Buy back', 'Today']);
    });

    it('says all an item does in its row on a finger, which points at nothing, with its level in red while the reader is below it', () => {
      const p = mount({ coarse: true });
      const helm: ItemInstance = { ...item('cap', 'helm-1'), requiredLevel: 13 };
      const level = () => p.panel.root.querySelector('[data-item="helm-1"] .ware-details > p');
      p.render(mercus(), { ...NONE, level: 12 }, carrying({ coins: 20 }), false, { buyBack: [helm, item('cudgel'), rare] });
      showBuyBack(p);
      expect([level()?.textContent, level()?.classList.contains('service-text--refused')]).toEqual(['Requires level 13', true]);
      expect(sale(p.panel, 'cudgel-1')).toBe("Cudgel8 damage a secondA swing every 1 s8 damage a swingYour Balance keeps up, so you don't stumble.");
      expect(sale(p.panel, 'amulet-rare')).toBe('Wheat-Ear Pendant of ReverieRare+11 SpiritYou need 30c more.');
      p.render(mercus(), { ...NONE, level: 13 }, carrying({ coins: 100 }), false, { buyBack: [helm] });
      expect([level()?.textContent, level()?.classList.contains('service-text--refused')]).toEqual(['Requires level 13', false]);
    });

    it('grays out buying back what the purse does not cover or the bag has no room for, and says why', () => {
      const p = mount();
      const pendant = 'Buy back Wheat-Ear Pendant of Reverie for 50c (disabled)';
      p.render(mercus(), NONE, carrying({ coins: 20 }), false, { buyBack: [rare, item('cudgel')] });
      showBuyBack(p);
      expect([sale(p.panel, 'amulet-rare'), p.buttons()]).toEqual([
        'Wheat-Ear Pendant of ReverieYou need 30c more.',
        expect.arrayContaining([pendant, 'Buy back Cudgel for 1c']),
      ]);
      const fullBag = Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxBagItems }, (_, index) => item('cap', `cap-${index}`));
      p.render(mercus(), NONE, carrying({ coins: 500, bag: fullBag }), false, { buyBack: [rare] });
      expect([sale(p.panel, 'amulet-rare'), p.buttons()]).toEqual(['Wheat-Ear Pendant of ReverieYour bag is full.', expect.arrayContaining([pendant])]);

      // Fireworks go in with a full bag as far as a stack there has room.
      const fireworks = (count: number): ItemInstance => ({ ...item('fireworks', `fireworks-${count}`), count });
      p.render(mercus(), NONE, carrying({ coins: 500, bag: [...fullBag.slice(1), fireworks(18)] }), false, { buyBack: [fireworks(2), fireworks(5)] });
      expect(p.buttons()).toEqual(expect.arrayContaining(['Buy back Fireworks ×2 for 25c', 'Buy back Fireworks ×5 for 62c (disabled)']));
      expect([sale(p.panel, 'fireworks-2'), sale(p.panel, 'fireworks-5')]).toEqual(['Fireworks ×2', 'Fireworks ×5Your bag is full.']);
    });

    it('offers to sell from the bag only where the windows cannot stand beside it, and steps aside for them', () => {
      const p = mount();
      p.render(mercus(), NONE, NOTHING, false, { beside: false });
      expect(p.buttons().slice(2, 3)).toEqual(['Sell from bag']);
      p.press('Sell from bag');
      expect(p.calls).toEqual(['openBag']);
      p.render(mercus(), NONE, NOTHING, false, { beside: true });
      expect(p.buttons()).not.toContain('Sell from bag');
      p.render(mercus(), NONE, NOTHING, false, { beside: false, steppedAside: true });
      expect(p.panel.root.classList.contains('hidden')).toBe(true);
      p.render(mercus(), NONE, NOTHING, false, { beside: false });
      expect(p.panel.root.classList.contains('hidden')).toBe(false);
    });

    it('says in a row on a finger what an item to use up does', () => {
      const p = mount({ coarse: true });
      p.render(mercus(), NONE, NOTHING, false, { buyBack: [item('fireworks')], beside: false });
      showBuyBack(p);
      expect(sale(p.panel, 'fireworks-1')).toContain('Goes up where you stand. Everyone near sees and hears it.');
    });

    it("says a set piece's set to buy back on a finger, lighting each step a reader of the line's role wears enough for while its set counts", () => {
      const WIMPLE_LINES = [
        ['+18 Health', true],
        ['+36 Balance', true],
        ['+7 Guard', true],
        ['+5% Spirit Recovery', true],
        ['+7 Health a Mend', true],
      ];
      const p = mount({ coarse: true });
      const setSays = () =>
        [...p.panel.root.querySelectorAll('[data-item="wimple"] .ware-details > p')].map((line) => [
          line.textContent,
          !line.classList.contains('service-text--off'),
        ]);
      p.render(mercus(), NONE, carrying({ coins: 1000, worn: setOf(3, 'healer') }), false, { buyBack: [wimple] });
      showBuyBack(p);
      expect(setSays()).toEqual([
        ...WIMPLE_LINES,
        ['The Votive Flame', true],
        ['3 of 6 pieces worn', true],
        ['(2) Renewal lasts 4 s longer.', false],
        ["(4) Deep Mend's channel is a third shorter.", false],
        ['(6) Radiance heals a third more.', false],
      ]);
      p.render(mercus(), { ...NONE, role: 'healer' }, carrying({ coins: 1000, worn: setOf(3, 'healer') }), false, { buyBack: [wimple] });
      expect(setSays()).toEqual([
        ...WIMPLE_LINES,
        ['The Votive Flame', true],
        ['3 of 6 pieces worn · 1 more for (4)', true],
        ['(2) Renewal lasts 4 s longer.', true],
        ["(4) Deep Mend's channel is a third shorter.", false],
        ['(6) Radiance heals a third more.', false],
      ]);
      // Two pieces of its set and three of the line's set at another tier: that set counts, so none of its steps is lit.
      const outnumbered = setOf(5, 'healer').map((piece, index) => (index < 2 ? piece : { ...piece, tier: 1 as const }));
      p.render(mercus(), { ...NONE, role: 'healer' }, carrying({ coins: 1000, worn: outnumbered }), false, { buyBack: [wimple] });
      expect(setSays()).toEqual([
        ...WIMPLE_LINES,
        ['The Votive Flame', true],
        ['2 of 6 pieces worn · 2 more for (4)', true],
        ['(2) Renewal lasts 4 s longer.', false],
        ["(4) Deep Mend's channel is a third shorter.", false],
        ['(6) Radiance heals a third more.', false],
      ]);
    });

    it("draws each good's and each item's to buy back as its icon in a slot framed in its rarity's color, a set piece's as its line's design", () => {
      const p = mount();
      p.render(mercus(), NONE, carrying({ coins: 100 }), false, { goods: [item('sword'), gloves], buyBack: [rare, { ...item('tunic'), tier: 3 }, wimple] });
      const icon = (row: string) => {
        const node = p.panel.root.querySelector<HTMLImageElement>(`${row} > .hud-item-slot > img`);
        return [
          node?.getAttribute('src'),
          node?.getAttribute('alt'),
          [...(node?.parentElement?.classList ?? [])].find((name) => name.startsWith('hud-rarity--')),
        ];
      };
      expect(icon('[data-good="sword-1"]')).toEqual([ITEM_ICONS.sword, '', 'hud-rarity--common']);
      expect(icon('[data-good="gloves-1"]')).toEqual([WARDROBE_ICONS.gloves[1], '', 'hud-rarity--uncommon']);
      showBuyBack(p);
      expect(icon('[data-item="amulet-rare"]')).toEqual([WARDROBE_ICONS.amulet[1], '', 'hud-rarity--rare']);
      expect(icon('[data-item="tunic-1"]')).toEqual(['/assets/UI/Items/tunic-t3.png', '', 'hud-rarity--common']);
      expect(icon('[data-item="wimple"]')).toEqual(['/assets/UI/Items/cap-healer-t3.png', '', 'hud-rarity--epic']);
      expect(p.panel.root.querySelector('[data-item="wimple"] .ware-name')?.textContent).toBe('Linen Wimple');
    });

    it('sells nothing into a full bag, and says so', () => {
      const p = mount();
      const fullBag = Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxBagItems }, (_, index) => item('cap', `cap-${index}`));
      p.render(mercus(), NONE, carrying({ coins: 500, bag: fullBag }), false, { goods: [item('dagger')] });
      expect(good(p.panel, 'dagger-1')).toContain('Your bag is full.');
      expect(p.buttons()).toContain('Buy Dagger for 60c (disabled)');
    });

    it('keeps the purse current through a trade, and hides it at a master', () => {
      const p = mount();
      const purseLine = (): HTMLElement => p.panel.root.querySelector<HTMLElement>('.service-purse')!;
      p.render(mercus(), NONE, carrying({ coins: 100 }));
      p.render(mercus(), NONE, carrying({ coins: 40, bag: [item('dagger')] }));
      expect(purseLine().textContent).toBe('40');
      expect(purseLine().classList.contains('hidden')).toBe(false);
      p.render(p.npc('fighterMaster'), NONE, carrying({ coins: 40 }));
      expect(purseLine().classList.contains('hidden')).toBe(true);
    });

    /** A recovering pool renders the shell several times a second, and a button replaced under a held pointer never gets its click. */
    it('keeps its buttons across a render that changed nothing, and locks every purchase but a buy-back while one is under way', () => {
      const p = mount();
      const inventory = carrying({ coins: 100, worn: [{ ...item('cap'), wear: 10 }] });
      const trades = { goods: [item('dagger')], buyBack: [item('cudgel')] };
      const buy = (): Element | null => p.panel.root.querySelector('[data-good="dagger-1"] button');
      const render = (progression: ProgressionMessage, tradeLocked = false): void =>
        p.panel.render(mercus(), { ...SHOWN, progression, inventory, tradeLocked, buyBack: trades.buyBack, goods: shelf });
      const shelf = { day: 3, items: trades.goods };
      render(NONE);
      const first = buy();
      render(NONE);
      expect(buy()).toBe(first);
      // Of the progression the shop reads no experience, so a frame of it leaves its buttons standing.
      render({ ...NONE, experience: 40 });
      expect(buy()).toBe(first);

      render(NONE, true);
      expect(p.buttons()).toEqual(['Today', 'Buy back (1)', 'Buy Dagger for 60c (disabled)', 'Repair all for 3c (disabled)', 'Close']);
      showBuyBack(p);
      expect(p.buttons()).toContain('Buy back Cudgel for 1c');
    });

    it('renders in German, naming each good and each item to buy back in the locale', () => {
      setLocale('de');
      const p = mount();
      const cap: ItemInstance = { ...item('cap'), rarity: 'uncommon', affixes: [{ affixId: 'guard', value: 2 }] };
      p.render(mercus(), NONE, carrying({ coins: 100 }), false, { goods: [item('sword')], buyBack: [cap] });
      expect(good(p.panel, 'sword-1')).toContain('Kurzschwert');
      expect(p.buttons().slice(0, 2)).toEqual(['Heute', 'Zurückkaufen (1)']);
      showBuyBack(p);
      expect(sale(p.panel, 'cap-1')).toBe('Botenstrohhut des Bollwerks');
      expect(p.buttons()).toContain('Botenstrohhut des Bollwerks für 25c zurückkaufen');
    });
  });

  describe('of the smith', () => {
    const incus = () => clientEntity({ id: 'npc:EdariaSquare/incus', kind: 'npc', name: 'Incus', service: 'smith' });
    const rows = (panel: ServicePanel): (string | null)[] => [...panel.root.querySelectorAll('[data-worn] .ware-text')].map((node) => node.textContent);

    it('lists each worn piece that has worn, the most worn first, and repairs one or all', () => {
      const p = mount();
      const worn = [{ ...item('sword'), wear: 40 }, item('cap'), { ...item('trousers'), wear: 100 }, item('amulet')];
      p.render(incus(), NONE, carrying({ coins: 500, worn, bag: [{ ...item('mace'), wear: 50 }] }));
      expect(p.text()).toContain('Incus repairs what you wear.');
      expect(rows(p.panel)).toEqual(['Field PantsWorn out. Adds nothing.', 'Short Sword60% left']);
      p.press('Repair Short Sword for 60c');
      p.press('Repair all for 100c');
      expect(p.calls).toEqual(['repair:sword-1', 'repair:all']);
    });

    it('grays each repair the purse does not cover, with the coins missing, as the purse changes with the panel open', () => {
      const p = mount();
      const worn = [
        { ...item('sword'), wear: 40 },
        { ...item('trousers'), wear: 50 },
      ];
      const shows = (coins: number) => {
        p.render(incus(), NONE, carrying({ coins, worn }));
        return [rows(p.panel), p.buttons().slice(0, 3)];
      };
      expect(shows(80)).toEqual([
        ['Field Pants50% left', 'Short Sword60% left'],
        ['Repair Field Pants for 20c', 'Repair Short Sword for 60c', 'Repair all for 80c'],
      ]);
      expect(shows(59)).toEqual([
        ['Field Pants50% left', 'Short Sword60% leftYou need 1c more.'],
        ['Repair Field Pants for 20c', 'Repair Short Sword for 60c (disabled)', 'Repair all for 80c (disabled)'],
      ]);
      expect(p.foot()).toContain('You need 21c more.');
    });

    it('says so where nothing worn needs repair', () => {
      const p = mount();
      p.render(incus(), NONE, carrying({ coins: 500, worn: [item('sword')] }));
      expect([p.body(), p.foot()]).toEqual(['Nothing you wear needs repair.', '']);
    });
  });

  describe('of the market', () => {
    const keeper = () => clientEntity({ id: 'npc:EdariaSquare/nundinus', kind: 'npc', name: 'Nundinus', service: 'market' });
    const rows = (panel: ServicePanel): (string | null)[] => [...panel.root.querySelectorAll('[data-ware] .ware-text')].map((node) => node.textContent);

    it('sells one or five fireworks, grayed with the reason as the purse and the bag change with the panel open', () => {
      const p = mount();
      const shows = (inventory: Inventory) => {
        p.render(keeper(), NONE, inventory);
        return [rows(p.panel), p.buttons().slice(0, 2)];
      };
      const fits = ['Fireworks', 'Fireworks ×5'].map((name) => `${name}Everyone near sees and hears it.`);
      expect(shows(carrying({ coins: 125 }))).toEqual([fits, ['Buy Fireworks for 25c', 'Buy Fireworks ×5 for 125c']]);
      p.press('Buy Fireworks ×5 for 125c');
      expect(p.calls).toEqual(['buyWare:fireworks:5']);
      expect(shows(carrying({ coins: 124 }))).toEqual([
        [fits[0], 'Fireworks ×5You need 1c more.'],
        ['Buy Fireworks for 25c', 'Buy Fireworks ×5 for 125c (disabled)'],
      ]);
      // A full bag whose stack has room for two more.
      const caps = Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxBagItems - 1 }, (_, index) => item('cap', `cap-${index}`));
      expect(shows(carrying({ coins: 500, bag: [...caps, { ...item('fireworks'), count: 18 }] }))).toEqual([
        [fits[0], 'Fireworks ×5Your bag is full.'],
        ['Buy Fireworks for 25c', 'Buy Fireworks ×5 for 125c (disabled)'],
      ]);
    });
  });

  describe('of the chest', () => {
    const fixture: ServiceCarrier = { id: 'fixture:EdariaInn/chest', name: undefined, position: { x: 0, z: 0 }, service: 'chest' };
    const cap = item('cap');
    const boots = item('boots');
    const tabs = (p: ReturnType<typeof mount>): string[] =>
      [...p.panel.root.querySelectorAll('.service-tabs [role="tab"]:not(.hidden)')].map(
        (node) => `${node.textContent}${node.getAttribute('aria-selected') === 'true' ? '*' : ''}`,
      );
    /** The items on the shelf shown, by the place each lies at. */
    const lying = (p: ReturnType<typeof mount>): string[] =>
      [...p.panel.root.querySelectorAll('[data-chest] [data-item]')].map(
        (node) => `${node.parentElement!.getAttribute('data-chest')} ${node.getAttribute('data-item')}`,
      );
    const press = (p: ReturnType<typeof mount>, tab: string): void =>
      [...p.panel.root.querySelectorAll<HTMLButtonElement>('.service-tabs [role="tab"]')].find((node) => node.textContent === tab)!.click();

    it('shows each shelf on a tab of its own, and the next to buy after them, grayed with the coins missing', () => {
      const p = mount();
      const chest = chestWith(2, [0, 3, cap], [1, 0, boots]);
      p.render(fixture, NONE, carrying({ coins: 1999 }), false, { chest });
      expect([p.panel.root.querySelector('h1')?.textContent, tabs(p), lying(p)]).toEqual(['Your chest', ['Shelf 1*', 'Shelf 2', '+ Shelf'], ['3 cap-1']]);
      expect(p.text()).toContain('All your dreamers share this chest.1 of 24');
      press(p, 'Shelf 2');
      expect([tabs(p), lying(p)]).toEqual([['Shelf 1', 'Shelf 2*', '+ Shelf'], ['24 boots-1']]);
      press(p, '+ Shelf');
      expect(p.text()).toContain('Another shelf holds 24 more items, for all your dreamers.You need 1c more.');
      expect([lying(p), p.buttons()]).toEqual([[], expect.arrayContaining(['Buy a shelf for 2,000c (disabled)'])]);
      p.render(fixture, NONE, carrying({ coins: 2000 }), false, { chest });
      p.press('Buy a shelf for 2,000c');
      expect(p.calls).toEqual(['buyShelf:2']);
      // Its answer turns the tab open into the shelf bought.
      p.render(fixture, NONE, NOTHING, false, { chest: { ...chest, shelves: 3 } });
      expect(tabs(p)).toEqual(['Shelf 1', 'Shelf 2', 'Shelf 3*', '+ Shelf']);
      p.render(fixture, NONE, NOTHING, false, { chest: { ...chest, shelves: 5 } });
      expect(tabs(p)).toEqual(['Shelf 1', 'Shelf 2', 'Shelf 3*', 'Shelf 4', 'Shelf 5']);
    });

    it('brings up the shelf an item lands on, but stays where one lands on the shelf shown', () => {
      const p = mount();
      const at = (chest: Chest): string | undefined => {
        p.render(fixture, NONE, NOTHING, false, { chest });
        return tabs(p).find((tab) => tab.endsWith('*'));
      };
      expect(at(chestWith(2, [1, 0, boots]))).toBe('Shelf 1*');
      expect(at(chestWith(2, [1, 0, boots], [1, 1, cap]))).toBe('Shelf 2*');
      expect(at(chestWith(2, [0, 0, boots], [1, 0, cap]))).toBe('Shelf 2*');
      expect(at(chestWith(2, [1, 0, cap]))).toBe('Shelf 2*');
    });

    it('keeps the part of an item that still lies where it lay, so a frame between two clicks loses no press', () => {
      const p = mount();
      const part = (): Element | null => p.panel.root.querySelector('[data-item="boots-1"]');
      p.render(fixture, NONE, NOTHING, false, { chest: chestWith(1, [0, 0, cap], [0, 1, boots]) });
      const first = part();
      p.render(fixture, NONE, carrying({ coins: 5, bag: [cap] }), false, { chest: chestWith(1, [0, 1, { ...boots }]) });
      expect([part() === first, lying(p)]).toEqual([true, ['1 boots-1']]);
    });

    it('opens on its first shelf, and says when it could not be read', () => {
      const p = mount();
      const chest = chestWith(2);
      p.render(fixture, NONE, NOTHING, false, { chest });
      press(p, 'Shelf 2');
      p.render(undefined, NONE);
      p.render(fixture, NONE, NOTHING, false, { chest });
      expect(tabs(p)[0]).toBe('Shelf 1*');
      p.render(fixture, NONE, NOTHING, false, { chest: 'unavailable' });
      const shown = [...p.panel.root.querySelectorAll('.service-body p')].filter((node) => node.closest('.hidden') === null).map((node) => node.textContent);
      expect(shown).toEqual(["Your chest won't open right now. Everything in it is safe."]);
    });

    it('offers to put in from the bag only where the windows cannot stand beside it', () => {
      const p = mount({ coarse: true });
      const offers = (beside: boolean): boolean => {
        p.render(fixture, NONE, NOTHING, false, { chest: chestWith(1), beside });
        return [...p.panel.root.querySelectorAll('button')].find((node) => node.textContent === 'Put in from bag')!.closest('.hidden') === null;
      };
      expect([offers(true), offers(false)]).toEqual([false, true]);
      p.press('Put in from bag');
      expect(p.calls).toEqual(['openBag']);
    });
  });
});

describe('the fallen notice', () => {
  function mount() {
    let wakes = 0;
    const notice = new FallenNotice(() => {
      wakes += 1;
    });
    const visible = (): string[] =>
      [...notice.root.querySelectorAll('button')].filter((node) => node.closest('.hidden') === null).map((node) => node.textContent ?? '');
    const press = (label: string): void => [...notice.root.querySelectorAll('button')].find((node) => node.textContent === label)!.click();
    return { notice, visible, press, wakes: () => wakes };
  }

  beforeEach(() => setLocale('en'));

  it('shows only while the player lies fallen', () => {
    const n = mount();
    n.notice.render({ fallen: false, raise: undefined }, 0);
    expect(n.notice.root.classList.contains('hidden')).toBe(true);
    n.notice.render({ fallen: true, raise: undefined }, 0);
    expect(n.notice.root.classList.contains('hidden')).toBe(false);
    expect(n.notice.root.textContent).toContain('You cannot move, but you can still speak.');
  });

  it('gives up in two steps, naming where the dreamer will wake', () => {
    const n = mount();
    n.notice.render({ fallen: true, raise: undefined }, 0);
    expect(n.visible()).toEqual(['Give up']);
    n.press('Give up');
    expect(n.visible()).toEqual(['Stay', 'Wake there']);
    expect(n.notice.root.textContent).toContain('You will wake at the inn, weakened, and your gear wears further.');
    expect(n.wakes()).toBe(0);
    n.press('Stay');
    expect(n.visible()).toEqual(['Give up']);
    n.press('Give up');
    n.press('Wake there');
    expect(n.wakes()).toBe(1);
  });

  it('starts from the first step again after the dreamer has stood up', () => {
    const n = mount();
    n.notice.render({ fallen: true, raise: undefined }, 0);
    n.press('Give up');
    n.notice.render({ fallen: false, raise: undefined }, 0);
    n.notice.render({ fallen: true, raise: undefined }, 0);
    expect(n.visible()).toEqual(['Give up']);
  });

  it('shows a raise as a bar beside its words while one runs, naming every Healer holding on', () => {
    const n = mount();
    const raise = n.notice.root.querySelector<HTMLElement>('.fallen-notice__raise')!;
    const fill = (): HTMLElement => raise.querySelector('.hud-timed__fill')!;
    const timed = (): string[] => [fill().style.animationDuration, fill().style.animationDelay];
    expect(raise.classList.contains('hidden')).toBe(true);
    const bar = raise.querySelector('[role="progressbar"]')!;
    const first = { fallen: true, raise: { progress: 0, seconds: 6, healerNames: ['Lumi'], atMs: 0, endsAtMs: 6000 } };
    n.notice.render(first, 2000);
    expect([raise.classList.contains('hidden'), raise.textContent, ...timed()]).toEqual([false, 'Lumi draws you back', '6000ms', '-2000ms']);
    // A repaint within one snapshot leaves the fill running, which a new element would start over.
    const before = [...n.notice.root.querySelectorAll('*')];
    n.notice.render(first, 2500);
    expectSameElements([...n.notice.root.querySelectorAll('*')], before);
    // A reader asks the bar for what the fill shows, which moves on between two snapshots.
    expect([bar.getAttribute('aria-label'), bar.getAttribute('aria-valuetext'), bar.getAttribute('aria-valuenow')]).toEqual(['Being drawn back', '4 s', '33']);
    n.notice.tick(3500);
    expect([bar.getAttribute('aria-valuetext'), bar.getAttribute('aria-valuenow')]).toEqual(['3 s', '58']);
    n.notice.render({ fallen: true, raise: { progress: 0.5, seconds: 2, healerNames: ['Lumi', 'Bren'], atMs: 3000, endsAtMs: 5000 } }, 3000);
    expect([raise.textContent, ...timed()]).toEqual(['Lumi and Bren draw you back', '2000ms', '0ms']);
    // Broken off, and begun anew by more hands with as many seconds left.
    expect([bar.getAttribute('aria-valuetext'), bar.getAttribute('aria-valuenow')]).toEqual(['2 s', '50']);
    n.notice.render({ fallen: true, raise: undefined }, 0);
    expect(raise.classList.contains('hidden')).toBe(true);
    n.notice.render({ fallen: true, raise: { progress: 0, seconds: 2, healerNames: ['Lumi', 'Bren', 'Ida'], atMs: 4000, endsAtMs: 6000 } }, 4000);
    expect([bar.getAttribute('aria-valuetext'), bar.getAttribute('aria-valuenow')]).toEqual(['2 s', '0']);
  });

  it('names the Healers drawing the player back as German lists them', () => {
    setLocale('de');
    const n = mount();
    n.notice.render({ fallen: true, raise: { progress: 0, seconds: 2, healerNames: ['Lumi', 'Bren'], atMs: 0, endsAtMs: 2000 } }, 0);
    expect(n.notice.root.textContent).toContain('Lumi und Bren holen dich zurück');
  });
});

/**
 * The session, the two panels, and the play field each have a suite of their own. These drive the
 * whole composition over a socket, because only that shows a press reaches the session and a
 * button reaches the request it names.
 */
describe('the sound through the shell', () => {
  let container: HTMLElement;

  beforeEach(() => {
    setLocale('en');
    container = element('div');
    document.body.append(container);
  });

  afterEach(() => {
    container.remove();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  const EFFECT_CLIPS = [...new Set(Object.values(bundledSoundRegistry().cues).flatMap((cue) => cue.clips))];
  /** Every effect the registry names, as the pack's manifest lists it. */
  const EFFECTS_PACK = {
    version: 1,
    clips: Object.fromEntries(
      EFFECT_CLIPS.map((clipId) => [
        clipId,
        { kind: 'sfx', renditions: [{ file: `${clipId}.mp3`, codec: 'mp3', rate: 48_000, channels: 1, frames: 48_000, gain: 0 }], impact: 0 },
      ]),
    ),
  };

  /** The meadows' beds by day and by night and the tavern's, and the title, beside every effect. */
  const PLACES_PACK = {
    version: 1,
    clips: {
      ...EFFECTS_PACK.clips,
      'music-title': { kind: 'music', renditions: [{ file: 'music-title.mp3', codec: 'mp3', rate: 48_000, channels: 2, frames: 6_288_270, gain: 0 }] },
      ...Object.fromEntries(
        ['ambience-meadows', 'ambience-meadows-night', 'ambience-tavern'].map((clipId) => [
          clipId,
          {
            kind: 'ambience',
            renditions: [{ file: `${clipId}.mp3`, codec: 'mp3', rate: 48_000, channels: 1, frames: 48_000, gain: 0 }],
            loop: { start: 0, end: 48_000 },
          },
        ]),
      ),
    },
  };

  /** A shell on the login card that hears through a fake context, `pack` served, and a login the test answers frame by frame. */
  function listening(state: AudioContextState = 'running', pack: unknown = EFFECTS_PACK) {
    const audio = new FakeAudioContext();
    audio.setState(state);
    const asked = serveAudioPack(pack);
    const { factory, latest } = fakeSocketFactory();
    const shell = ownShell(
      new AppShell({
        container,
        capabilities: { hasWebGL: true },
        startRendering: false,
        socketFactory: factory,
        createAudioContext: () => audio.asContext(),
      }),
    );
    // These tests hear the title over the splash and never look at it. Its first frame would draw the
    // grounds of every sector its shots frame, inline with no `Worker` here, which takes seconds a test.
    vi.spyOn(shell.splash!, 'update').mockImplementation(() => {});
    const logIn = (): ((message: SomnioMessage) => void) => {
      shell.controller.beginSession({ kind: 'login', credentials: { email: 'tester@example.com', password: 'hunter22', rememberMe: false } });
      const socket = latest();
      const deliver = (message: SomnioMessage): void => socket.deliverText(encodeSomnioMessage(message));
      socket.open();
      deliver({ tag: 'hello', payload: { protocolVersion: SOMNIO_PROTOCOL_CONSTANTS.helloVersion } });
      deliver({ tag: 'loginResult', payload: { result: 'ok' } });
      return deliver;
    };
    /** Every effect fetched, which the session's sound going live starts, so none is left to fetch once the test has finished. */
    const prewarmed = (): Promise<void> => vi.waitFor(() => expect(asked).toHaveLength(EFFECT_CLIPS.length + 1));
    /** Logged in, and the player's own body placed in a meadow. */
    const placed = async (): Promise<void> => {
      const deliver = logIn();
      deliver(enterSpaceFrame());
      deliver(sectorFrame(outdoorSector('Meadow', { x: 0, z: 0 })));
      deliver(entityFrame());
      await prewarmed();
    };
    return { shell, audio, asked, latest, logIn, placed, prewarmed };
  }

  it("sounds the login card's buttons, whose clips are read ahead of the first press", async () => {
    const { shell, asked } = listening();
    await vi.waitFor(() => expect(asked.filter((url) => /ui-(press|release)\./.test(url))).toHaveLength(2));
    const played = vi.spyOn(shell.sound, 'play');
    const logIn = [...container.querySelectorAll('button')].find((node) => node.textContent === 'Log In')!;
    logIn.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 1, button: 0 }));
    logIn.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1, button: 0 }));
    expect(played.mock.calls).toEqual([['ui-press'], ['ui-release']]);
    // The page's own cursor, drawn along the edges, stands over everything else.
    expect(container.lastElementChild?.classList.contains('edge-cursor')).toBe(true);
  });

  it('plays no effect on the login card, the character card, and up to the body placed, plays them from then on, and stops as the session ends', async () => {
    const { shell, asked, logIn, prewarmed } = listening();
    expect(shell.sound.audible()).toBe(false);
    const deliver = logIn();
    deliver({
      tag: 'characters',
      payload: {
        characters: [{ id: 'saibot', name: 'Saibot', people: 'vigils', level: 1, outfit: [], place: { spaceId: 'outdoors', x: 10, z: 10 } }],
      },
    });
    expect(shell.controller.presentedOverlay?.kind).toBe('characters');
    expect(shell.sound.audible()).toBe(false);
    deliver(enterSpaceFrame());
    deliver(sectorFrame(outdoorSector('Meadow', { x: 0, z: 0 })));
    expect(shell.sound.audible()).toBe(false);
    // A button's two sounds alone are read before the world.
    expect(asked.filter((url) => !/audio\.json|ui-(press|release)\./.test(url))).toEqual([]);

    deliver(entityFrame());
    expect(shell.sound.audible()).toBe(true);
    // The effects start decoding as the session's sound goes live.
    await prewarmed();
    expect(asked).toContain(`/assets/Audio/${EFFECT_CLIPS[0]}.mp3`);

    shell.controller.logOut();
    expect(shell.sound.audible()).toBe(false);
  });

  it('lets the sound start inside any press, on the login card too, and leaves it waiting in the world until one', async () => {
    const { shell, audio, placed } = listening('suspended');
    const resume = vi.spyOn(audio, 'resume');
    await placed();
    expect(resume).not.toHaveBeenCalled();

    const email = shell.overlays.loginEmail;
    email.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    email.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
    email.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    email.focus();
    email.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
    expect(resume).toHaveBeenCalledTimes(4);
  });

  it('goes quiet at once on a hide, and suspends the context once the fade has run', async () => {
    const { shell, audio, placed } = listening();
    await placed();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    const suspend = vi.spyOn(audio, 'suspend');

    tabTo('hidden');
    expect(shell.sound.audible()).toBe(false);
    vi.advanceTimersByTime(299);
    expect(suspend).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(suspend).toHaveBeenCalledOnce();
  });

  it('schedules a window the player opens from its start, and nothing for a plain click on the play field or a hover over a slot', async () => {
    const { shell, placed } = listening();
    await placed();
    await shell.sound.clips?.prewarmEffects();
    const scheduled = (): string[] => shell.sound.debugState().scheduled.map(({ cueId }) => cueId);
    const canvas = container.querySelector('canvas')!;
    vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 200, 100));
    const field = { button: 0, clientX: 150, clientY: 30, bubbles: true, pointerType: 'mouse' };
    canvas.dispatchEvent(new PointerEvent('pointerdown', field));
    window.dispatchEvent(new PointerEvent('pointerup', field));
    container.querySelector('.hud-slot--walk')!.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' }));
    expect(scheduled()).toEqual([]);

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', cancelable: true }));
    expect(scheduled()).toEqual(['ui-open']);
    expect(shell.sound.debugState().scheduled[0]).toMatchObject({ startAt: 0, landsAt: 0 });
  });

  it('runs again on a return while the suspend is still under way', async () => {
    const { shell, audio, placed } = listening();
    await placed();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    const suspend = vi.spyOn(audio, 'suspend');
    const states: AudioContextState[] = [];
    audio.addEventListener('statechange', () => states.push(audio.state));

    tabTo('hidden');
    vi.advanceTimersByTime(300);
    expect(suspend).toHaveBeenCalledOnce();
    expect(audio.state).toBe('running');
    tabTo('visible');
    await vi.waitFor(() => expect(states).toEqual(['suspended', 'running']));
    expect(shell.sound.audible()).toBe(true);
  });

  it('starts quiet in a tab hidden as the page loads, and plays once it shows', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    tabTo('hidden');
    const { shell, placed } = listening();
    await placed();
    expect(shell.sound.audible()).toBe(false);
    expect(shell.sound.debugState().hidden).toBe(true);
    expect((shell.sound.graph!.visibility as unknown as FakeGainNode).gain.valueAt(0.3)).toBe(0);

    tabTo('visible');
    expect(shell.sound.audible()).toBe(true);
  });

  /** Draws a frame of the shell at `timestamp`, as its render loop does. */
  const frame = (shell: AppShell, timestamp = performance.now()): void => (shell as unknown as { onFrame(timestamp: number): void }).onFrame(timestamp);
  /** The place voices sounding, by their clip and whether each fades in, holds, or fades out. */
  const places = (shell: AppShell): [string, string][] => shell.placeSound.debugState().map(({ clipId, fade }) => [clipId, fade]);

  it.each([
    ['by day', 12 * 3600, 'ambience-meadows'],
    ['by night', 23 * 3600, 'ambience-meadows-night'],
  ])('plays the bed of the place the player stands in %s, frame by frame', async (_label, worldSeconds, clipId) => {
    const { shell, logIn } = listening('running', PLACES_PACK);
    const deliver = logIn();
    deliver(enterSpaceFrame('outdoors', worldSeconds));
    deliver(sectorFrame(outdoorSector('NorthMeadow', { x: 0, z: 0 })));
    deliver(entityFrame());
    await shell.sound.clips?.prewarmEffects();
    await vi.waitFor(() => {
      frame(shell);
      expect(places(shell)).toEqual([[clipId, 'in']]);
    });
  });

  it('plays the title over the login card and the character card, and fades it out for the place once the body is placed', async () => {
    const { shell, logIn } = listening('running', PLACES_PACK);
    await shell.sound.clips?.prewarmEffects();
    await vi.waitFor(() => {
      frame(shell);
      expect(places(shell)).toEqual([['music-title', 'in']]);
    });
    const deliver = logIn();
    deliver({
      tag: 'characters',
      payload: {
        characters: [{ id: 'saibot', name: 'Saibot', people: 'vigils', level: 1, outfit: [], place: { spaceId: 'outdoors', x: 10, z: 10 } }],
      },
    });
    frame(shell);
    expect(places(shell).map(([clipId]) => clipId)).toEqual(['music-title']);

    deliver(enterSpaceFrame('outdoors', 12 * 3600));
    deliver(sectorFrame(outdoorSector('NorthMeadow', { x: 0, z: 0 })));
    // The card has gone with the join, and the title plays on until the body is placed.
    expect(shell.controller.presentedOverlay).toBeUndefined();
    frame(shell);
    expect(places(shell).map(([clipId, fade]) => [clipId, fade === 'out'])).toEqual([['music-title', false]]);

    deliver(entityFrame());
    await vi.waitFor(() => {
      frame(shell);
      expect(places(shell)).toEqual([
        ['ambience-meadows', 'in'],
        ['music-title', 'out'],
      ]);
    });
  });

  it('plays the title afresh on the login card after Log Out on the character card', async () => {
    const { shell, logIn } = listening('running', PLACES_PACK);
    await shell.sound.clips?.prewarmEffects();
    const deliver = logIn();
    deliver({
      tag: 'characters',
      payload: {
        characters: [{ id: 'saibot', name: 'Saibot', people: 'vigils', level: 1, outfit: [], place: { spaceId: 'outdoors', x: 10, z: 10 } }],
      },
    });
    await vi.waitFor(() => {
      frame(shell);
      expect(places(shell)).toEqual([['music-title', 'steady']]);
    });

    [...container.querySelectorAll('button')].find((button) => button.textContent === 'Log Out')!.click();
    frame(shell);
    expect(shell.controller.presentedOverlay?.kind).toBe('login');
    expect(places(shell)).toEqual([['music-title', 'in']]);
  });

  it('plays the title afresh on the login card after a session that ended in the world, though it had played out', async () => {
    const { shell, audio, latest, logIn } = listening('running', PLACES_PACK);
    await shell.sound.clips?.prewarmEffects();
    const deliver = logIn();
    deliver({
      tag: 'characters',
      payload: {
        characters: [{ id: 'saibot', name: 'Saibot', people: 'vigils', level: 1, outfit: [], place: { spaceId: 'outdoors', x: 10, z: 10 } }],
      },
    });
    await vi.waitFor(() => {
      frame(shell);
      expect(places(shell)).toEqual([['music-title', 'steady']]);
    });
    // The shell's own element, which happy-dom never plays to its end.
    Object.defineProperty(audio.mediaSources.at(-1)!.mediaElement, 'ended', { value: true });
    frame(shell);
    expect(places(shell)).toEqual([]);

    deliver(enterSpaceFrame('outdoors', 12 * 3600));
    deliver(sectorFrame(outdoorSector('NorthMeadow', { x: 0, z: 0 })));
    deliver(entityFrame());
    await vi.waitFor(() => {
      frame(shell);
      expect(places(shell)).toEqual([['ambience-meadows', 'in']]);
    });

    latest().deliverClose();
    frame(shell);
    expect(shell.controller.presentedOverlay?.kind).toBe('login');
    expect(places(shell)).toEqual([['music-title', 'in']]);
  });

  it('plays the title on through a login the server never answers, on the same login card', async () => {
    const { shell, latest } = listening('running', PLACES_PACK);
    await shell.sound.clips?.prewarmEffects();
    await vi.waitFor(() => {
      frame(shell);
      expect(places(shell)).toEqual([['music-title', 'steady']]);
    });

    shell.controller.beginSession({ kind: 'login', credentials: { email: 'tester@example.com', password: 'hunter22', rememberMe: false } });
    latest().deliverError();
    frame(shell);
    expect(shell.controller.presentedOverlay?.kind).toBe('login');
    expect(places(shell)).toEqual([['music-title', 'steady']]);
  });

  it('plays no title while a remembered session resumes with no card up, and plays it once a card shows', async () => {
    localStorage.setItem('somnio.sessionToken', JSON.stringify({ token: 'tok', expiresAt: Date.now() + 60_000 }));
    try {
      const { shell } = listening('running', PLACES_PACK);
      await shell.sound.clips?.prewarmEffects();
      expect(shell.controller.presentedOverlay).toBeUndefined();
      frame(shell);
      expect(places(shell)).toEqual([]);
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
      expect(shell.controller.presentedOverlay?.kind).toBe('gameMenu');
      frame(shell);
      expect(places(shell)).toEqual([]);

      shell.controller.logOut();
      await vi.waitFor(() => {
        frame(shell);
        expect(places(shell)).toEqual([['music-title', 'in']]);
      });
    } finally {
      localStorage.removeItem('somnio.sessionToken');
    }
  });

  it("holds the last place's bed through a door until the new space's body is placed, then crossfades to the new place's", async () => {
    const { shell, logIn } = listening('running', PLACES_PACK);
    const deliver = logIn();
    deliver(enterSpaceFrame('outdoors', 12 * 3600));
    deliver(sectorFrame(outdoorSector('NorthMeadow', { x: 0, z: 0 })));
    deliver(entityFrame());
    await shell.sound.clips?.prewarmEffects();
    await vi.waitFor(() => {
      frame(shell);
      expect(places(shell)).toEqual([['ambience-meadows', 'in']]);
    });

    deliver(enterSpaceFrame('inn', 12 * 3600));
    frame(shell);
    expect(places(shell)).toEqual([['ambience-meadows', 'in']]);

    deliver(sectorFrame(interiorSector('EdariaInn')));
    deliver(entityFrame({ x: 5, z: 5 }));
    await vi.waitFor(() => {
      frame(shell);
      expect(places(shell)).toEqual([
        ['ambience-meadows', 'out'],
        ['ambience-tavern', 'in'],
      ]);
    });
  });

  it('pans a cue at a body to the side of the screen it stands on from the player', async () => {
    const { shell, logIn } = listening();
    const deliver = logIn();
    deliver(enterSpaceFrame());
    deliver(sectorFrame(outdoorSector('Meadow', { x: 0, z: 0 })));
    deliver(entityFrame());
    deliver(entityFrame({ id: 'east', name: 'Bren', x: 16, z: 10 }));
    deliver(entityFrame({ id: 'west', name: 'Lumi', x: 4, z: 10 }));
    await shell.sound.clips?.prewarmEffects();
    frame(shell);
    deliver({ tag: 'blow', payload: { attackerId: 'east', targetId: 'self', hit: false } });
    deliver({ tag: 'blow', payload: { attackerId: 'west', targetId: 'self', hit: false } });
    const swings = shell.sound.debugState().scheduled.filter(({ cueId }) => cueId === 'swing');
    expect(swings.map(({ pan }) => Math.sign(pan))).toEqual([1, -1]);
  });

  // The models do not load here, so a plain blow has no clip to wait for and lands at once. A
  // Cleave's blow waits for the sweep to pass its body all the same.
  it.each([
    ['sounds a blow as it lands', false],
    ['schedules none of the sound of a blow queued before a short hide as it lands', true],
  ])('%s', async (_label, hides) => {
    const { shell, logIn } = listening();
    const deliver = logIn();
    deliver(enterSpaceFrame());
    deliver(sectorFrame(outdoorSector('Meadow', { x: 0, z: 0 })));
    deliver(entityFrame({ facing: headingFromVector(1, 0) }));
    deliver(entityFrame({ id: 'monster:1', kind: 'monster', characterModelId: 'wolf', name: 'Wolf', x: 11, z: 10 }));
    await shell.sound.clips?.prewarmEffects();
    let clock = performance.now();
    frame(shell, clock);
    deliver({ tag: 'ability', payload: { entityId: 'self', abilityId: 'cleave' } });
    deliver({ tag: 'blow', payload: { attackerId: 'self', targetId: 'monster:1', hit: true } });
    const scheduled = (): string[] => shell.sound.debugState().scheduled.map(({ cueId }) => cueId);
    expect(scheduled()).toEqual(['ability-cleave']);
    if (hides) {
      tabTo('hidden');
      tabTo('visible');
    }
    for (let frames = 0; frames < 60; frames += 1) frame(shell, (clock += 16));
    expect(scheduled()).toEqual(hides ? ['ability-cleave'] : ['ability-cleave', 'hit-blunt-flesh', 'creature-wolf-hurt']);
  });

  it('plays again at once on a return before the fade has run, with no suspend and no state change', async () => {
    const { shell, audio, placed } = listening();
    await placed();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    const suspend = vi.spyOn(audio, 'suspend');
    const stateChanged = vi.fn();
    audio.addEventListener('statechange', stateChanged);

    tabTo('hidden');
    vi.advanceTimersByTime(200);
    tabTo('visible');
    vi.advanceTimersByTime(1000);

    expect(suspend).not.toHaveBeenCalled();
    expect(stateChanged).not.toHaveBeenCalled();
    expect(shell.sound.audible()).toBe(true);
  });

  it('leaves no timer of its own once disposed in a hidden tab before the fade has run', async () => {
    const { shell, placed } = listening();
    await placed();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    const timers = vi.getTimerCount();
    tabTo('hidden');
    expect(vi.getTimerCount()).toBeGreaterThan(timers);

    shell.dispose();

    expect(vi.getTimerCount()).toBe(timers);
  });
});

describe('the play field and the panels through the shell', () => {
  // His committed id, since the trial and the task he gives name him by it.
  const PUGNAX = 'npc:EdariaFighterHall/pugnax';
  const MERCUS = 'npc:Meadow/mercus';
  let container: HTMLElement;

  beforeEach(() => {
    setLocale('en');
    container = element('div');
    document.body.append(container);
  });

  afterEach(() => {
    container.remove();
    vi.restoreAllMocks();
  });

  /** A player in the world beside Pugnax, with another dreamer near, and every frame the client has sent since. */
  function playing(meadow: Sector = outdoorSector('Meadow', { x: 0, z: 0 }), self: Partial<EntityMessage> = {}) {
    const { factory, latest } = fakeSocketFactory();
    const shell = ownShell(new AppShell({ container, capabilities: { hasWebGL: true }, startRendering: false, socketFactory: factory }));
    shell.overlays.loginEmail.value = 'tester@example.com';
    (container.querySelector('input[type="password"]') as HTMLInputElement).value = 'hunter22';
    container.querySelector('form')?.dispatchEvent(new Event('submit', { cancelable: true }));
    const socket = latest();
    const deliver = (message: SomnioMessage): void => socket.deliverText(encodeSomnioMessage(message));
    socket.open();
    deliver({ tag: 'hello', payload: { protocolVersion: SOMNIO_PROTOCOL_CONSTANTS.helloVersion } });
    deliver({ tag: 'loginResult', payload: { result: 'ok' } });
    deliver(enterSpaceFrame());
    deliver(sectorFrame(meadow));
    deliver(entityFrame(self));
    deliver(entityFrame({ id: PUGNAX, kind: 'npc', name: 'Pugnax', x: 10, z: 9, service: 'fighterMaster' }));
    deliver(entityFrame({ id: 'bren', name: 'Bren', x: 11, z: 10 }));
    deliver({ tag: 'energy', payload: fullPools(NO_STATS) });
    deliver(progressionFrame(undefined));
    socket.sent.length = 0;
    const sent = (): SomnioMessage[] => socket.sent.map((text) => decodeSomnioMessage(text));
    const press = (label: string): void => {
      const node = [...container.querySelectorAll('button')].find((candidate) => candidate.textContent === label);
      if (node === undefined) throw new Error(`no button "${label}"`);
      node.click();
    };
    const canvas = container.querySelector('canvas')!;
    const tags = (): string[] => sent().map((message) => message.tag);
    return { shell, deliver, sent, press, canvas, tags };
  }

  function closePanel(): void {
    container.querySelector<HTMLButtonElement>('.service-panel .fantasy-close')!.click();
  }

  /** The canvas laid out at 200 x 100 px, and a pointer event at a page point on it. */
  function onCanvas(p: ReturnType<typeof playing>) {
    vi.spyOn(p.canvas, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 200, 100));
    return (type: string, at: { x: number; y: number }, init: PointerEventInit = {}): PointerEvent =>
      new PointerEvent(type, { button: 0, clientX: at.x, clientY: at.y, bubbles: true, ...init });
  }

  /** A mouse resting at page points on the canvas `onCanvas` lays out, seen as a frame is drawn, and what stands under it there. */
  function resting(p: ReturnType<typeof playing>) {
    const pointer = onCanvas(p);
    const under = vi.spyOn(document, 'elementFromPoint').mockReturnValue(p.canvas);
    const focus = vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    const frame = (): void => (p.shell as unknown as { onFrame(timestamp: number): void }).onFrame(performance.now());
    const rest = (at: { x: number; y: number }, pointerType = 'mouse'): void => {
      p.canvas.dispatchEvent(pointer('pointermove', at, { pointerType, buttons: 0 }));
      frame();
    };
    /** As many frames as a change under a mouse that rests takes to show, at most. */
    const settle = (): void => {
      frame();
      frame();
    };
    return { pointer, under, focus, frame, rest, settle, cursor: () => p.canvas.className };
  }

  /** A player in Edaria, who can enter its inn, and what the band says in a frame drawn `afterMs` after the last. */
  function atTheInn() {
    let clock = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => clock);
    const square = outdoorSector('EdariaSquare', { x: 0, z: 0 });
    const p = playing(square);
    const banner = container.querySelector('.hud-quest-banner')!;
    const said = (afterMs = 100): string | null | undefined => {
      clock += afterMs;
      (p.shell as unknown as { onFrame(timestamp: number): void }).onFrame(clock);
      return banner.classList.contains('hidden') ? undefined : banner.textContent;
    };
    const enterInn = (): void => {
      p.deliver(enterSpaceFrame('EdariaInn'));
      p.deliver(sectorFrame(interiorSector('EdariaInn')));
      p.deliver(entityFrame({ x: 5, z: 5 }));
    };
    return { ...p, square, said, enterInn };
  }

  it('names each place the player enters after the first in a band, and starts anew for the dreamer played next', () => {
    const { shell, deliver, square, said, enterInn } = atTheInn();
    expect(said()).toBeUndefined();
    enterInn();
    expect(said()).toBe('Inn');
    expect(said(25_100)).toBeUndefined();

    deliver(enterSpaceFrame());
    deliver(sectorFrame(square));
    deliver(entityFrame());
    expect(said()).toBeUndefined();
    expect(said(1100)).toBe('Edaria');
    shell.hud.openWindow('map');
    expect(said()).toBeUndefined();
    shell.hud.closeWindow('map');
    expect(said()).toBeUndefined();

    shell.controller.leaveGame();
    expect(said()).toBeUndefined();
    deliver({ tag: 'characters', payload: { characters: [] } });
    enterInn();
    expect(shell.controller.inWorld).toBe(true);
    expect(said()).toBeUndefined();
  });

  it('names no place while the loading cover stands, and names it once that goes', () => {
    const { shell, said, enterInn } = atTheInn();
    expect(said()).toBeUndefined();
    const covered = vi.spyOn(shell.controller, 'loadingCovered', 'get').mockReturnValue(true);
    enterInn();
    expect([said(), said()]).toEqual([undefined, undefined]);
    covered.mockReturnValue(false);
    expect(said()).toBe('Inn');
  });

  it('tells what a fall wore once the loading cover goes, for its whole time though the cover rises again, and not to the dreamer played next', () => {
    const { shell, deliver, said, enterInn } = atTheInn();
    const notice = (): boolean => !container.querySelector('.hud-wear-notice')!.classList.contains('hidden');
    const worn = (condition: number): SomnioMessage => inventoryFrame(carrying({ worn: [{ ...item('sword'), wear: 100 - condition }] }));
    const fallAndRise = (condition: number): void => {
      deliver({ tag: 'condition', payload: { entityId: 'self', condition: 'fallen' } });
      deliver(worn(condition));
      deliver({ tag: 'condition', payload: { entityId: 'self', condition: 'hurt' } });
    };
    deliver(worn(40));
    const covered = vi.spyOn(shell.controller, 'loadingCovered', 'get').mockReturnValue(true);
    fallAndRise(30);
    said();
    expect(notice()).toBe(false);
    covered.mockReturnValue(false);
    said();
    expect(notice()).toBe(true);
    covered.mockReturnValue(true);
    said(20_000);
    expect(notice()).toBe(false);
    covered.mockReturnValue(false);
    said();
    said(6000);
    expect(notice()).toBe(true);
    said(1000);
    expect(notice()).toBe(false);

    covered.mockReturnValue(true);
    fallAndRise(0);
    shell.controller.leaveGame();
    said();
    covered.mockReturnValue(false);
    deliver({ tag: 'characters', payload: { characters: [] } });
    enterInn();
    said();
    expect(notice()).toBe(false);
  });

  it('lets go of who was near one dreamer as the player leaves them for another', () => {
    const { shell, said } = atTheInn();
    said();
    expect(shell.hud.nearby.laidOut.places).toEqual(['bren']);
    shell.controller.leaveGame();
    said();
    expect(shell.hud.nearby.laidOut.places).toEqual([]);
  });

  it('hands the maps the ground, the quests, the drops, and the hunters the server told of, and the night outdoors in a room too', () => {
    const { shell, deliver, said, enterInn } = atTheInn();
    const { columns, rows } = seenGrid(committedSectors().find(({ name }) => name === 'WestMeadow')!);
    const cells = encodeBase64(new Uint8Array(Math.ceil((columns * rows) / 8)).fill(0xff));
    deliver(entityFrame({ id: 'monster:1', kind: 'monster', name: 'Shambler', x: 12, z: 10 }));
    const ticked = vi.spyOn(shell.hud, 'tick');
    const shown = () => {
      said();
      const small = shell.hud.paintedMaps.small!;
      // The town, whose ground everyone knows, ends 10 m west of the player.
      const west = 15 * small.view.pixelsPerMeter;
      return {
        west: small.placeAt({ x: -west * Math.cos(NORTH_TURN), y: -west * Math.sin(NORTH_TURN) })?.says.title,
        turnsIn: small.pins.filter(({ mark }) => mark.marker === 'turnIn').flatMap(({ mark }) => mark.quests),
        found: small.dots.map(({ mark }) => mark.look).filter((look) => look === 'drop' || look === 'hunter'),
      };
    };
    expect(shown()).toEqual({ west: undefined, turnsIn: [], found: [] });
    deliver({ tag: 'seenGround', payload: { lands: [{ sector: 'WestMeadow', cells }] } });
    deliver({ tag: 'quests', payload: { active: [{ questId: 'newcomer-errand', progress: [1, 1, 1, 1, 1] }], done: [], bounties: [] } });
    deliver({ tag: 'loot', payload: { lootId: 'near', x: 8, z: 12, contents: { kind: 'trophy', monsterKind: 'ghost' } } });
    deliver({ tag: 'hunters', payload: { monsterIds: ['monster:1'] } });
    expect(shown()).toEqual({ west: 'West Meadow', turnsIn: ['newcomer-errand'], found: ['drop', 'hunter'] });

    // `enterSpaceFrame` starts the world at midnight.
    enterInn();
    said();
    expect(ticked.mock.lastCall?.[2]).toMatchObject({ spaceId: 'EdariaInn', night: 1 });
  });

  describe('what of the land says something', () => {
    const POST = 'sight:EarlySummer/signpost';
    const POT = 'sight:EarlySummer/pot';
    const at = (id: string, modelId: string, x: number, z: number, yaw = 0) => ({ id, modelId, x, z, yaw, elevation: 0 });
    /** A signpost north-east of the player with a board to the north and one to the south, and a pot of the quest that has it lit, which says something once it is. */
    const sightMeadow = outdoorSector(
      'EarlySummer',
      { x: 0, z: 0 },
      {
        placements: [at('post', 'way-post', 13, 8), at('north', 'way-arm-a', 13, 8, 90), at('south', 'way-arm-b', 13, 8, 270), at('pot', 'smudge-pot', 8, 12)],
        things: [{ id: 'pot', placement: 'pot', group: 'smudge-pots', verb: 'light', doneModelId: 'smudge-pot-lit' }],
        sights: [
          {
            id: 'signpost',
            placement: 'post',
            title: 'Signpost',
            arms: [
              { placement: 'north', land: 'EdariaSquare' },
              { placement: 'south', land: 'Savanna' },
            ],
          },
          { id: 'pot', placement: 'pot', title: 'Serena', line: 'She only wanted to lie down for a moment.' },
        ],
      },
    );
    const meadow = () => {
      const p = playing(sightMeadow);
      p.deliver({ ...sectorFrame(sightMeadow), payload: { sector: sightMeadow, landLevels: [{ land: 'Savanna', lowest: 7, highest: 8 }] } } as SomnioMessage);
      return p;
    };
    const said = (): (string | null)[] | undefined => {
      const tip = container.querySelector('.hud [role="tooltip"]')!;
      return tip.classList.contains('hidden')
        ? undefined
        : [...tip.querySelectorAll('.hud-tip__title, .hud-tip__line, .hud-tip__way > :not(.hud-tip__arrow)')].map((node) => node.textContent);
    };
    const SIGNPOST = ['Signpost', 'Edaria', 'Savanna', 'Level 7 to 8'];

    it('names under a resting mouse the land each arm of a signpost points to, its arrow the way it does on the screen, with the levels at home there in the color they read in, and leaves the cursor and a press as they are', () => {
      const p = meadow();
      const { rest, cursor, pointer } = resting(p);
      expect(said()).toBeUndefined();
      rest(p.shell.pagePointOfSight(POST)!);
      expect([cursor(), said()]).toEqual(['cursor-point', SIGNPOST]);
      const [north, south] = [...container.querySelectorAll<HTMLElement>('.hud-tip__arrow')].map((arrow) => Number.parseFloat(arrow.style.rotate));
      expect(Math.abs(north! - south!)).toBe(180);
      expect(north).toBeLessThan(0);
      expect(container.querySelector<HTMLElement>('.hud-tip__way-level')!.dataset.con).toBe('red');

      p.canvas.dispatchEvent(pointer('pointerdown', p.shell.pagePointOfSight(POST)!, { pointerType: 'mouse', buttons: 1 }));
      window.dispatchEvent(new PointerEvent('pointerup', { pointerType: 'mouse' }));
      expect(p.shell.session.predictor.walk?.kind).toBe('path');

      rest({ x: 30, y: 60 });
      expect(said()).toBeUndefined();
    });

    it("says it on a finger's tap, walking nowhere, until the next press or a few seconds later", () => {
      let clock = 1000;
      vi.spyOn(performance, 'now').mockImplementation(() => clock);
      const p = meadow();
      const { pointer, frame } = resting(p);
      const tap = (point: { x: number; y: number }): void => {
        const finger = { pointerType: 'touch', pointerId: 1, isPrimary: true };
        p.canvas.dispatchEvent(pointer('pointerdown', point, { ...finger, buttons: 1 }));
        window.dispatchEvent(pointer('pointerup', point, finger));
        frame();
      };
      tap(p.shell.pagePointOfSight(POST)!);
      expect(said()).toEqual(SIGNPOST);
      expect(p.shell.session.predictor.walk).toBeUndefined();
      clock += 5000;
      frame();
      expect(said()).toBeUndefined();

      tap(p.shell.pagePointOfSight(POST)!);
      expect(said()).toBeDefined();
      tap({ x: 30, y: 60 });
      expect(said()).toBeUndefined();
    });

    it('has a thing say something only to a dreamer who has done it', () => {
      const p = meadow();
      const { rest } = resting(p);
      const log = (handled: string[]): SomnioMessage => ({
        tag: 'quests',
        payload: {
          active: [{ questId: 'smoke-for-the-swarm', progress: [handled.length], ...(handled.length === 0 ? {} : { handled }) }],
          done: [],
          bounties: [],
        },
      });
      p.deliver(log([]));
      expect(p.shell.pagePointOfSight(POT)).toBeUndefined();
      p.deliver(log(['thing:EarlySummer/pot']));
      rest(p.shell.pagePointOfSight(POT)!);
      expect(said()).toEqual(['Serena', 'She only wanted to lie down for a moment.']);
    });

    it('says what a model to sit on says too, under a resting mouse, with a press there still taking the seat', () => {
      const well = outdoorSector(
        'EarlySummer',
        { x: 0, z: 0 },
        { placements: [at('well', 'town-well', 13, 9)], sights: [{ id: 'well', placement: 'well', title: 'The well', line: 'Four spouts.' }] },
      );
      const p = playing(well);
      const { rest, cursor } = resting(p);
      rest(p.shell.pagePointOfSight('sight:EarlySummer/well')!);
      expect([cursor(), said()]).toEqual(['cursor-stool', ['The well', 'Four spouts.']]);
    });

    it('keeps quiet under a mouse while slot 1 acts, and speaks again once it does not', () => {
      const p = meadow();
      const { pointer, rest } = resting(p);
      p.deliver(entityFrame({ id: 'monster:1', kind: 'monster', x: 12, z: 10 }));
      p.canvas.dispatchEvent(pointer('pointerdown', p.shell.pagePointOf('monster:1')!, { pointerType: 'mouse' }));
      window.dispatchEvent(new PointerEvent('pointerup', { pointerType: 'mouse' }));
      expect(p.shell.session.engaged).toBe(true);
      rest(p.shell.pagePointOfSight(POST)!);
      expect(said()).toBeUndefined();

      p.deliver({ tag: 'leave', payload: { entityId: 'monster:1', leftGame: false } });
      expect(p.shell.session.engaged).toBe(false);
      rest(p.shell.pagePointOfSight(POST)!);
      expect(said()).toEqual(SIGNPOST);
    });
  });

  /** Whether a cancelable Esc at the window went unprevented. Every Esc a shell hears is prevented before anything else. */
  const pressEscape = (): boolean => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));

  it('lets go of every window and document listener and the viewport once disposed', () => {
    const added = [vi.spyOn(window, 'addEventListener'), vi.spyOn(document, 'addEventListener')];
    const p = playing();
    const calls = added.flatMap((spy) => spy.mock.calls);
    expect(calls.length).toBeGreaterThan(0);
    expect(pressEscape()).toBe(false);

    p.shell.dispose();

    const held = calls.filter(([, , options]) => typeof options !== 'object' || options.signal?.aborted !== true).map(([type]) => type);
    expect(held).toEqual([]);
    expect(pressEscape()).toBe(true);
    expect(ReportingResizeObserver.observing.size).toBe(0);
  });

  it('is disposed once the test that built it has finished', () => {
    onTestFinished(() => expect(pressEscape()).toBe(true));
    playing();
    expect(pressEscape()).toBe(false);
  });

  /** A hidden tab draws no frames, and its timer wakes only when the browser lets it, which `wake` stands for. */
  describe('in a hidden tab', () => {
    const RUN_TICK_METERS = gaitMetersPerSecond('run') * (MAX_TICK_ELAPSED_MS / 1000);
    const ALLOWANCE_TICKS = (MOVE_ALLOWANCE_SECONDS * 1000) / MAX_TICK_ELAPSED_MS;
    let clock: number;
    let wake: () => void;
    let ticker: number;

    beforeEach(() => {
      clock = 1000;
      ticker = 0;
      vi.spyOn(performance, 'now').mockImplementation(() => clock);
      vi.spyOn(globalThis, 'setInterval').mockImplementation(((handler: () => void) => {
        wake = handler;
        ticker += 1;
        return ticker;
      }) as typeof setInterval);
      vi.spyOn(globalThis, 'clearInterval').mockImplementation(() => {});
    });

    // Shown here rather than when the test finishes, so the shell stops its timer while the timer mocks still stand.
    afterEach(() => tabTo('visible'));

    /**
     * A player walking a path south from (10, 10) to (10, 19), where they stand, and the moves they have reported. Its 9 m outlast the 6 m a run covers
     * in one wake, which walks at most the server's move allowance.
     */
    function walkingSouth() {
      const p = playing();
      p.shell.session.predictor.walkTo({ x: 10, z: 19 });
      const self = (): { x: number; z: number } => p.shell.controller.entities.get('self')!.position;
      const moves = (): { x: number; z: number }[] => p.sent().flatMap((message) => (message.tag === 'move' ? [message.payload] : []));
      return { p, self, moves };
    }

    it('walks a path on a wake at a time, reporting every tick as a drawn tab would', () => {
      const { p, self, moves } = walkingSouth();
      tabTo('hidden');

      for (let wakes = 0; wakes < 4; wakes += 1) {
        clock += 1000;
        wake();
      }

      expect(p.shell.session.predictor.walk).toBeUndefined();
      expect(self().x).toBe(10);
      expect(self().z).toBeCloseTo(19, 9);
      const reported = moves();
      expect(reported.length).toBeGreaterThanOrEqual(9 / RUN_TICK_METERS);
      for (const [index, move] of reported.slice(1).entries()) expect(distance(reported[index]!, move)).toBeLessThanOrEqual(RUN_TICK_METERS + 1e-9);
    });

    it('walks no more of a minute the timer slept through than the allowance holds', () => {
      const { self, moves } = walkingSouth();
      tabTo('hidden');

      clock += 60_000;
      wake();

      expect(self().z).toBeCloseTo(10 + ALLOWANCE_TICKS * RUN_TICK_METERS, 9);
      expect(moves().length).toBeLessThanOrEqual(ALLOWANCE_TICKS + 1);
    });

    it('walks the time since the last wake on its return, and hands the walk to the frames without stepping twice', () => {
      const { p, self } = walkingSouth();
      tabTo('hidden');
      const hiddenTicker = ticker;
      // Off the 0.1 s grid, as a real timer wakes, so the 50 ms the first wake leaves over count on return.
      clock += 1050;
      wake();
      clock += 450;

      tabTo('visible');
      expect(clearInterval).toHaveBeenCalledWith(hiddenTicker);
      expect(self().z).toBeCloseTo(10 + 15 * RUN_TICK_METERS, 9);
      // A frame's timestamp can precede the last tick the timer ran.
      p.shell.session.runTick(clock - 5);
      expect(self().z).toBeCloseTo(10 + 15 * RUN_TICK_METERS, 9);
      p.shell.session.runTick(clock + 16);
      expect(self().z).toBeCloseTo(10 + 15 * RUN_TICK_METERS + gaitMetersPerSecond('run') * 0.016, 9);
    });

    it('takes the door a path ends at, and reports nothing more until the server answers', () => {
      // A threshold's door faces north, so its trigger is the ground just north of z = 11.88.
      const doorMeadow = outdoorSector(
        'Meadow',
        { x: 0, z: 0 },
        {
          placements: [{ id: 'threshold-1', modelId: 'timber-room-threshold', x: 10, z: 12, yaw: 0, elevation: 0 }],
          doors: [{ id: 'exit', placement: 'threshold-1', anchor: 'main', target: { sector: 'Hall', door: 'entry' } }],
        },
      );
      const p = playing(doorMeadow);
      p.shell.session.predictor.walkTo({ x: 10, z: 11.6 });
      tabTo('hidden');

      clock += 1000;
      wake();
      const asked = p.tags().indexOf('useDoor');
      clock += 1000;
      wake();

      expect(p.sent().filter((message) => message.tag === 'useDoor')).toEqual([{ tag: 'useDoor', payload: { sector: 'Meadow', doorId: 'exit' } }]);
      expect(p.tags().slice(0, asked)).toContain('move');
      expect(p.tags().slice(asked + 1)).not.toContain('move');
      expect(p.shell.session.predictor.walk).toBeUndefined();
    });
  });

  it("walks toward a nightmare a mouse's left button presses with slot 1 on, as it goes down, and does nothing on the middle button", () => {
    const p = playing();
    const pointer = onCanvas(p);
    p.deliver(entityFrame({ id: 'monster:1', kind: 'monster', x: 12, z: 10 }));
    const ghost = p.shell.pagePointOf('monster:1')!;
    p.canvas.dispatchEvent(pointer('pointerdown', ghost, { button: 1, pointerType: 'mouse' }));
    expect(p.shell.session.target).toBeUndefined();

    p.canvas.dispatchEvent(pointer('pointerdown', ghost, { pointerType: 'mouse' }));
    expect([p.shell.session.target, p.shell.session.engaged]).toEqual(['monster:1', true]);
    expect(p.shell.session.predictor.walk).toMatchObject({ kind: 'path', destination: { x: 12, z: 10 } });
    window.dispatchEvent(new PointerEvent('pointerup'));
    expect(p.tags()).toContain('engage');
  });

  it("acts on a finger's tap on a body as it lifts", () => {
    const p = playing();
    const pointer = onCanvas(p);
    p.deliver(entityFrame({ id: 'monster:1', kind: 'monster', x: 12, z: 10 }));
    const ghost = p.shell.pagePointOf('monster:1')!;

    p.canvas.dispatchEvent(pointer('pointerdown', ghost, { pointerType: 'touch', pointerId: 1, isPrimary: true }));
    expect(p.shell.session.target).toBeUndefined();
    window.dispatchEvent(pointer('pointerup', ghost, { pointerType: 'touch', pointerId: 1 }));
    expect([p.shell.session.target, p.shell.session.gazeLocked, p.shell.session.engaged]).toEqual(['monster:1', true, true]);
  });

  it('only targets the body a pen rests on, and the lift then does nothing', () => {
    const p = playing();
    const pointer = onCanvas(p);
    p.deliver(entityFrame({ id: 'monster:1', kind: 'monster', x: 12, z: 10 }));
    const ghost = p.shell.pagePointOf('monster:1')!;
    const pressed = performance.now();

    p.canvas.dispatchEvent(pointer('pointerdown', ghost, { pointerType: 'pen', pointerId: 2, isPrimary: true }));
    p.shell.session.runTick(pressed + FINGER_HOLD_MS + 50);
    expect([p.shell.session.target, p.shell.session.gazeLocked]).toEqual(['monster:1', true]);
    window.dispatchEvent(pointer('pointerup', ghost, { pointerType: 'pen', pointerId: 2 }));
    expect([p.shell.session.engaged, p.shell.session.predictor.walk]).toEqual([false, undefined]);
    expect(p.tags()).not.toContain('engage');
  });

  describe('what a mouse points at', () => {
    const GHOST = 'monster:1';
    const GRASS = { x: 30, y: 20 };
    const FIST = 'hud-grabbing';
    const fist = (): boolean => document.documentElement.classList.contains(FIST);
    afterEach(() => document.documentElement.classList.remove(FIST));

    /** A mouse resting on open grass for some frames, and a Ghost walking under it. */
    function hunted(restedFrames = 0) {
      const p = playing();
      const mouse = resting(p);
      mouse.rest(GRASS);
      const { x, z } = p.shell.scene!.groundPointAt(GRASS.x / 100 - 1, 1 - GRASS.y / 50)!;
      const before = mouse.cursor();
      for (let frame = 0; frame < restedFrames; frame += 1) mouse.frame();
      p.deliver(entityFrame({ id: GHOST, kind: 'monster', name: 'Ghost', x, z }));
      mouse.settle();
      return { p, ...mouse, before };
    }

    it.each([0, 1])('shows the sword within two ticks over a nightmare that walks under a mouse rested for %i more', (restedFrames) => {
      const { before, cursor } = hunted(restedFrames);
      expect([before, cursor()]).toEqual(['cursor-point', 'cursor-attack']);
    });

    it('is picked before every second tick while the mouse rests, and before the next once it moves', () => {
      const { p, frame, rest } = hunted();
      const pick = vi.spyOn(p.shell.scene!, 'pressTargetAt');
      for (let ticks = 0; ticks < 6; ticks += 1) frame();
      const resting = pick.mock.calls.length;
      rest(GRASS);
      rest(GRASS);
      expect([resting, pick.mock.calls.length]).toEqual([3, 5]);
    });

    it('is nothing under a panel that opens over a resting mouse, and the nightmare again once it closes', () => {
      const { p, under, settle, cursor } = hunted();
      under.mockReturnValue(p.shell.hud.root);
      settle();
      const covered = cursor();
      under.mockReturnValue(p.canvas);
      settle();
      expect([covered, cursor()]).toEqual(['cursor-point', 'cursor-attack']);
    });

    it('is nothing from the tick after the window loses the focus, and the nightmare again from the one after it is back', () => {
      const { focus, frame, cursor } = hunted();
      const shown = [false, true].map((focused) => {
        focus.mockReturnValue(focused);
        window.dispatchEvent(new Event(focused ? 'focus' : 'blur'));
        frame();
        return cursor();
      });
      expect(shown).toEqual(['cursor-point', 'cursor-attack']);
    });

    it.each(['touch', 'pen'])('is nothing under a %s', (pointerType) => {
      const { rest, cursor } = hunted();
      rest(GRASS, pointerType);
      expect(cursor()).toBe('cursor-point');
    });

    it('is nothing once the connection is lost', () => {
      const { p, frame, cursor } = hunted();
      vi.spyOn(p.shell.splash!, 'update').mockReturnValue(undefined);
      p.shell.controller.logOut();
      frame();
      expect([p.shell.controller.connectionState, cursor()]).toEqual(['disconnected', 'cursor-point']);
    });

    it("leaves the cursor's last place over the world as it moves onto the HUD, so a drop from the item card still flies there", () => {
      const { p, pointer, under, frame, cursor } = hunted();
      p.deliver(inventoryFrame(carrying({ bag: [item('cap')] })));
      p.shell.hud.openWindow('character');
      const part = container.querySelector<HTMLButtonElement>('.hud-window--character [data-place="0"] button')!;
      under.mockReturnValue(part);
      part.dispatchEvent(pointer('pointermove', { x: 170, y: 60 }, { pointerType: 'mouse', buttons: 0 }));
      frame();
      part.click();
      p.press('Drop');
      const { x, z } = p.shell.controller.entities.get(GHOST)!.position;
      const thrown = p.sent().flatMap((message) => (message.tag === 'dropItem' ? [message.payload.heading] : []));
      expect([cursor(), thrown]).toEqual(['cursor-point', [expect.closeTo(headingFromVector(x - 10, z - 10), 6)]]);
    });

    describe('a drop', () => {
      const mouse = { pointerType: 'mouse' };
      function pressing(pointerType = 'mouse') {
        const p = playing();
        const { pointer, rest, cursor } = resting(p);
        p.deliver({ tag: 'loot', payload: { lootId: 'near', x: 8, z: 12, contents: { kind: 'trophy', monsterKind: 'ghost' } } });
        const at = p.shell.pagePointOfLoot('near', 'label')!;
        rest(at, pointerType);
        const hand = cursor();
        p.canvas.dispatchEvent(pointer('pointerdown', at, { pointerType }));
        return { p, pointer, at, hand };
      }

      it.each<[string, (made: ReturnType<typeof pressing>) => void]>([
        ['a release', ({ pointer, at }) => window.dispatchEvent(pointer('pointerup', at, mouse))],
        ['a cancel', ({ pointer, at }) => window.dispatchEvent(pointer('pointercancel', at, mouse))],
        ['the window losing the focus', () => window.dispatchEvent(new Event('blur'))],
        [
          'an overlay opening',
          ({ p }) => {
            p.shell.controller.presentedOverlay = { kind: 'gameMenu' };
          },
        ],
      ])('is under the open hand, and under the fist from the press until %s', (_what, end) => {
        const made = pressing();
        const pressed = fist();
        end(made);
        expect([made.hand, pressed, fist()]).toEqual(['cursor-open', true, false]);
      });

      it('takes no fist under a finger', () => {
        const { hand } = pressing('touch');
        expect([hand, fist()]).toEqual(['cursor-point', false]);
      });
    });
  });

  describe('the bounty board', () => {
    const BOARD = 'fixture:Meadow/fixture-1';
    const boardMeadow = outdoorSector(
      'Meadow',
      { x: 0, z: 0 },
      {
        placements: [{ id: 'notice-board-1', modelId: 'notice-board', x: 14, z: 10, yaw: 35, elevation: 0 }],
        fixtures: [{ id: 'fixture-1', placement: 'notice-board-1', service: 'bountyBoard' }],
      },
    );

    it('is walked to on a left press at its drawn model and opened in speaking distance, after the move that brought the player there', () => {
      const p = playing(boardMeadow);
      const pointer = onCanvas(p);
      const [board] = makeDebugAPI(p.shell).fixtures();
      expect(board).toMatchObject({ id: BOARD, service: 'bountyBoard', x: 14, z: 10 });
      p.canvas.dispatchEvent(pointer('pointerdown', board!.screen!));
      window.dispatchEvent(new PointerEvent('pointerup'));
      expect(p.shell.session.predictor.walk).toMatchObject({ kind: 'path', destination: { x: 14, z: 10 } });
      for (let time = 0; time <= 4000 && !p.tags().includes('interact'); time += 50) p.shell.session.runTick(time);

      expect(p.sent().slice(-2)).toEqual([
        { tag: 'move', payload: expect.anything() },
        { tag: 'interact', payload: { carrierId: BOARD } },
      ]);
      const panel = container.querySelector('.service-panel')!;
      expect(panel.classList.contains('hidden')).toBe(false);
      expect(panel.querySelector('h1')?.textContent).toBe('Bounty board');
      expect(p.shell.session.target).toBeUndefined();
    });

    it("shows a notice at the cursor over the board and the pointing gauntlet over the ground, and says how many of the day's bounties are taken, or that there are none before any are known", () => {
      const now = Date.UTC(2026, 6, 1, 12);
      vi.spyOn(Date, 'now').mockReturnValue(now);
      const p = playing(boardMeadow);
      const { rest, settle, cursor } = resting(p);
      rest(p.shell.pagePointOfFixture(BOARD)!);
      expect(cursor()).toBe('cursor-notice');
      const tip = container.querySelector('.hud [role="tooltip"]')!;
      const said = (): (string | null)[] => [...tip.querySelectorAll('p, .hud-tip__title')].map((node) => node.textContent);
      expect(said()).toEqual(['Bounty board', 'No bounties today.']);
      const day = boardDay(now);
      const bounty = (land: string): Bounty => ({ day, land, monsterKind: 'ghost', objective: 'driveOff', count: 6, reward: { coins: 72, gear: 1 } });
      const bounties = [bounty('EdariaArena'), bounty('Graveyard')];
      p.deliver({ tag: 'quests', payload: { active: [], done: [bountyIdOf(bounties[0]!)], bounties } });
      settle();
      expect(said()).toEqual(['Bounty board', '1 of 2 taken today', `New bounties in ${Math.floor((boardTurnsAt(day) - now) / 3_600_000)} h`]);
      rest({ x: 170, y: 60 });
      expect(cursor()).toBe('cursor-point');
    });

    it('does nothing on a right press', () => {
      const p = playing(boardMeadow);
      const pointer = onCanvas(p);
      const board = p.shell.pagePointOfFixture(BOARD)!;
      p.canvas.dispatchEvent(pointer('pointerdown', board, { button: 2, buttons: 2, pointerType: 'mouse' }));
      expect(p.shell.session.predictor.walk).toBeUndefined();
      expect([p.shell.session.target, p.shell.session.gazeLocked]).toEqual([undefined, false]);
      expect(p.sent()).toEqual([]);
    });
  });

  describe('a door', () => {
    const doorMeadow = outdoorSector(
      'Meadow',
      { x: 0, z: 0 },
      {
        placements: [{ id: 'house-1', modelId: 'building-house', x: 14, z: 8, yaw: 270, elevation: 0 }],
        doors: [{ id: 'to-hall', placement: 'house-1', anchor: 'main', target: { sector: 'Hall', door: 'exit' } }],
      },
    );

    it('does nothing on a right press, leaving the target as it is', () => {
      const p = playing(doorMeadow);
      const pointer = onCanvas(p);
      p.deliver(entityFrame({ id: 'monster:1', kind: 'monster', x: 12, z: 10 }));
      p.shell.session.selectEntity('monster:1');
      const sentBefore = p.sent().length;

      p.canvas.dispatchEvent(pointer('pointerdown', p.shell.pagePointOfDoor('Meadow', 'to-hall')!, { button: 2, buttons: 2, pointerType: 'mouse' }));

      expect([p.shell.session.target, p.shell.session.predictor.walk, p.sent().length]).toEqual(['monster:1', undefined, sentBefore]);
    });

    it("walks to the door a mouse's left button presses as it goes down, and asks for it on the way", () => {
      let clock = 1000;
      vi.spyOn(performance, 'now').mockImplementation(() => clock);
      const p = playing(doorMeadow);
      const pointer = onCanvas(p);

      p.canvas.dispatchEvent(pointer('pointerdown', p.shell.pagePointOfDoor('Meadow', 'to-hall')!, { pointerType: 'mouse' }));
      expect(p.shell.session.predictor.walk).toMatchObject({ kind: 'path' });
      for (; clock <= 5000 && !p.tags().includes('useDoor'); clock += 50) p.shell.session.runTick(clock);

      expect(p.sent().filter((message) => message.tag === 'useDoor')).toEqual([{ tag: 'useDoor', payload: { sector: 'Meadow', doorId: 'to-hall' } }]);
    });

    it('presses the door a finger rests on only as it lifts, and asks for it on the way', () => {
      let clock = 1000;
      vi.spyOn(performance, 'now').mockImplementation(() => clock);
      const p = playing(doorMeadow);
      const pointer = onCanvas(p);
      const finger = { pointerType: 'touch', pointerId: 1, isPrimary: true };
      const door = p.shell.pagePointOfDoor('Meadow', 'to-hall')!;

      p.canvas.dispatchEvent(pointer('pointerdown', door, finger));
      for (; clock <= 2000; clock += 50) p.shell.session.runTick(clock);
      expect([p.shell.session.predictor.walk, p.tags().includes('useDoor')]).toEqual([undefined, false]);
      window.dispatchEvent(pointer('pointerup', door, finger));
      expect(p.shell.session.predictor.walk).toMatchObject({ kind: 'path' });
      for (; clock <= 6000 && !p.tags().includes('useDoor'); clock += 50) p.shell.session.runTick(clock);

      expect(p.sent().filter((message) => message.tag === 'useDoor')).toEqual([{ tag: 'useDoor', payload: { sector: 'Meadow', doorId: 'to-hall' } }]);
    });

    it("rests a finger's press on the door, and a second finger landing walks nowhere and asks for no door", () => {
      let clock = 1000;
      vi.spyOn(performance, 'now').mockImplementation(() => clock);
      const p = playing(doorMeadow);
      const pointer = onCanvas(p);
      const finger = (pointerId: number) => ({ pointerType: 'touch', pointerId, isPrimary: pointerId === 1 });
      const door = p.shell.pagePointOfDoor('Meadow', 'to-hall')!;

      p.canvas.dispatchEvent(pointer('pointerdown', door, finger(1)));
      expect(p.shell.session.groundPressHeld).toBe(false);
      p.canvas.dispatchEvent(pointer('pointerdown', { x: door.x + 30, y: door.y }, finger(2)));
      window.dispatchEvent(pointer('pointerup', { x: door.x + 30, y: door.y }, finger(2)));
      window.dispatchEvent(pointer('pointerup', door, finger(1)));
      for (; clock <= 3000; clock += 50) p.shell.session.runTick(clock);

      expect([p.shell.session.predictor.walk, p.tags().includes('useDoor')]).toEqual([undefined, false]);
    });
  });

  it("targets the body a mouse's right button presses without walking, facing it, and clears the target on the ground, under their own body too", () => {
    const p = playing();
    const pointer = onCanvas(p);
    p.deliver(entityFrame({ id: 'monster:1', kind: 'monster', x: 12, z: 10 }));
    const right = { button: 2, buttons: 2, pointerType: 'mouse' };
    const ghost = p.shell.pagePointOf('monster:1')!;
    const selection = vi.spyOn(p.shell.scene!, 'showSelection');

    p.canvas.dispatchEvent(pointer('pointerdown', ghost, right));
    expect([p.shell.session.target, p.shell.session.gazeLocked, p.shell.session.engaged]).toEqual(['monster:1', true, false]);
    expect(selection.mock.calls.at(-1)).toEqual(['monster:1', { locked: true, acting: false }]);
    expect(p.shell.session.predictor.walk).toBeUndefined();

    p.canvas.dispatchEvent(pointer('pointerdown', ghost, { pointerType: 'mouse' }));
    window.dispatchEvent(pointer('pointerup', ghost, { pointerType: 'mouse' }));
    expect([p.shell.session.gazeLocked, p.shell.session.engaged]).toEqual([true, true]);
    p.canvas.dispatchEvent(pointer('pointerdown', p.shell.pagePointOf('self')!, right));
    expect([p.shell.session.target, p.shell.session.gazeLocked, p.shell.session.engaged]).toEqual([undefined, false, false]);

    p.canvas.dispatchEvent(pointer('pointerdown', ghost, right));
    p.canvas.dispatchEvent(pointer('pointerdown', { x: 170, y: 60 }, right));
    expect(p.shell.session.target).toBeUndefined();
    expect(p.sent().filter((message) => message.tag === 'target')).toEqual([
      { tag: 'target', payload: { targetId: 'monster:1' } },
      { tag: 'target', payload: {} },
      { tag: 'target', payload: { targetId: 'monster:1' } },
      { tag: 'target', payload: {} },
    ]);
  });

  it("walks to the body a mouse's left button presses, locking the facing and switching slot 1 on there, which a right press at it leaves as they stand", () => {
    const p = playing();
    const pointer = onCanvas(p);
    p.deliver(entityFrame({ id: 'monster:1', kind: 'monster', x: 12, z: 10 }));
    p.deliver(entityFrame({ id: 'bren', kind: 'player', name: 'Bren', x: 8, z: 10 }));
    const right = { button: 2, buttons: 2, pointerType: 'mouse' };
    const selection = vi.spyOn(p.shell.scene!, 'showSelection');
    const press = (id: string, buttons: Partial<PointerEventInit> = {}): void => {
      const at = p.shell.pagePointOf(id)!;
      p.canvas.dispatchEvent(pointer('pointerdown', at, { pointerType: 'mouse', ...buttons }));
      window.dispatchEvent(pointer('pointerup', at, { pointerType: 'mouse' }));
    };

    press('monster:1');
    expect([p.shell.session.target, p.shell.session.gazeLocked]).toEqual(['monster:1', true]);
    expect(p.shell.session.predictor.walk).toMatchObject({ kind: 'path', destination: { x: 12, z: 10 } });
    expect(selection.mock.calls.at(-1)).toEqual(['monster:1', { locked: true, acting: true }]);
    press('monster:1', right);
    expect(selection.mock.calls.at(-1)).toEqual(['monster:1', { locked: true, acting: true }]);

    press('bren', right);
    expect([p.shell.session.target, p.shell.session.facingFree, p.shell.session.gazeLocked]).toEqual(['bren', false, true]);
    expect(selection.mock.calls.at(-1)).toEqual(['bren', { locked: true, acting: false }]);
    expect(p.sent().filter((message) => message.tag === 'target' || message.tag === 'engage')).toEqual([
      { tag: 'target', payload: { targetId: 'monster:1' } },
      { tag: 'engage', payload: { on: true } },
      { tag: 'target', payload: { targetId: 'bren' } },
    ]);
  });

  it("queues a nightmare a mouse's left button presses with Shift held behind the target, without walking to it, and takes it off the queue on another", () => {
    const p = playing();
    const pointer = onCanvas(p);
    p.deliver(entityFrame({ id: 'monster:1', kind: 'monster', x: 12, z: 10 }));
    p.deliver(entityFrame({ id: 'monster:2', kind: 'monster', x: 12, z: 12 }));
    const shiftPress = (id: string): void => {
      const at = p.shell.pagePointOf(id)!;
      p.canvas.dispatchEvent(pointer('pointerdown', at, { pointerType: 'mouse', shiftKey: true }));
      window.dispatchEvent(pointer('pointerup', at, { pointerType: 'mouse', shiftKey: true }));
    };

    shiftPress('monster:1');
    expect([p.shell.session.target, p.shell.session.engaged, p.shell.session.queue]).toEqual(['monster:1', true, []]);
    shiftPress('monster:2');
    expect([p.shell.session.target, p.shell.session.queue]).toEqual(['monster:1', ['monster:2']]);
    expect(p.shell.session.predictor.walk).toMatchObject({ kind: 'path', destination: { x: 12, z: 10 } });
    shiftPress('monster:1');
    expect(p.shell.session.queue).toEqual(['monster:2']);
    shiftPress('monster:2');
    expect(p.shell.session.queue).toEqual([]);
    expect(p.sent().filter((message) => message.tag === 'target')).toEqual([{ tag: 'target', payload: { targetId: 'monster:1' } }]);
  });

  it.each([
    ['an NPC', PUGNAX],
    ['a dreamer', 'bren'],
  ])("presses %s a mouse's left button presses with Shift held as a plain press does, with a nightmare targeted", (_label, id) => {
    const p = playing();
    const pointer = onCanvas(p);
    p.deliver(entityFrame({ id: 'monster:1', kind: 'monster', x: 12, z: 10 }));
    p.shell.session.selectEntity('monster:1');
    const at = p.shell.pagePointOf(id)!;

    p.canvas.dispatchEvent(pointer('pointerdown', at, { pointerType: 'mouse', shiftKey: true }));
    window.dispatchEvent(pointer('pointerup', at, { pointerType: 'mouse', shiftKey: true }));

    expect([p.shell.session.target, p.shell.session.queue, p.shell.session.predictor.walk?.kind]).toEqual([id, [], 'path']);
  });

  /** A button pressed while another is down fires no `pointerdown`, only a move naming it. */
  it('targets the body a right press made while the left button is down lands on', () => {
    const p = playing();
    const pointer = onCanvas(p);
    p.deliver(entityFrame({ id: 'monster:1', kind: 'monster', x: 12, z: 10 }));
    const mouse = { pointerType: 'mouse', pointerId: 1 };

    p.canvas.dispatchEvent(pointer('pointerdown', { x: 170, y: 60 }, { ...mouse, buttons: 1 }));
    p.canvas.dispatchEvent(pointer('pointermove', p.shell.pagePointOf('monster:1')!, { ...mouse, button: 2, buttons: 3 }));

    expect([p.shell.session.target, p.shell.session.gazeLocked]).toEqual(['monster:1', true]);
  });

  /** With another button still down, the left one coming up fires no `pointerup`, only a move naming it. */
  it('walks on a left press made while the right button is down', () => {
    const p = playing();
    const pointer = onCanvas(p);
    const mouse = { pointerType: 'mouse', pointerId: 1 };

    p.canvas.dispatchEvent(pointer('pointerdown', { x: 170, y: 60 }, { ...mouse, button: 2, buttons: 2 }));
    p.canvas.dispatchEvent(pointer('pointermove', { x: 170, y: 60 }, { ...mouse, button: 0, buttons: 3 }));
    expect(p.shell.session.predictor.walk).toBeUndefined();
    p.canvas.dispatchEvent(pointer('pointermove', { x: 170, y: 60 }, { ...mouse, button: 0, buttons: 2 }));

    expect(p.shell.session.predictor.walk).toBeDefined();
  });

  it("targets nothing on a pen's barrel button pressed while the pen is in contact", () => {
    const p = playing();
    const pointer = onCanvas(p);
    p.deliver(entityFrame({ id: 'monster:1', kind: 'monster', x: 12, z: 10 }));
    const pen = { pointerType: 'pen', pointerId: 1 };

    p.canvas.dispatchEvent(pointer('pointerdown', { x: 170, y: 60 }, { ...pen, buttons: 1 }));
    p.canvas.dispatchEvent(pointer('pointermove', p.shell.pagePointOf('monster:1')!, { ...pen, button: 2, buttons: 3 }));

    expect([p.shell.session.target, p.shell.session.gazeLocked]).toEqual([undefined, false]);
  });

  it('targets nothing on a right press from a pen or a finger', () => {
    const p = playing();
    const pointer = onCanvas(p);
    p.deliver(entityFrame({ id: 'monster:1', kind: 'monster', x: 12, z: 10 }));
    for (const pointerType of ['pen', 'touch']) p.canvas.dispatchEvent(pointer('pointerdown', p.shell.pagePointOf('monster:1')!, { button: 2, pointerType }));
    expect([p.shell.session.target, p.shell.session.gazeLocked]).toEqual([undefined, false]);
  });

  it('turns a held facing along the walk a press starts, and a freed one to the point a press lands on, with no move before it', () => {
    const p = playing();
    const pointer = onCanvas(p);
    const self = (): ClientEntity => p.shell.controller.entities.get('self')!;
    const walkTo = p.shell.pagePointOfGround({ x: 10.45, z: 10.45 })!;
    p.canvas.dispatchEvent(pointer('pointerdown', walkTo, { pointerType: 'mouse' }));
    p.shell.session.runTick(performance.now());
    expect(self().facing).toBe(0);
    window.dispatchEvent(pointer('pointerup', walkTo, { pointerType: 'mouse' }));
    p.shell.session.runTick(performance.now());
    expect(self().facing).toBeCloseTo(45, 6);

    p.shell.session.stopWalk();
    p.shell.session.toggleGazeLock();
    const faceTo = p.shell.pagePointOfGround({ x: 10.45, z: 9.55 })!;
    p.canvas.dispatchEvent(pointer('pointerdown', faceTo, { pointerType: 'mouse' }));
    p.shell.session.runTick(performance.now());
    const aim = p.shell.scene!.cursorFacingAt(faceTo.x / 100 - 1, 1 - faceTo.y / 50)!;
    expect(self().facing).toBeCloseTo(headingFromVector(aim.x - self().position.x, aim.z - self().position.z), 6);
  });

  it("turns a freed facing for no pen press until it resolves, landing or sliding within a tap's reach", () => {
    const p = playing();
    const pointer = onCanvas(p);
    const self = (): ClientEntity => p.shell.controller.entities.get('self')!;
    const pen = { pointerType: 'pen', pointerId: 1, isPrimary: true };
    p.shell.session.toggleGazeLock();
    const faceTo = p.shell.pagePointOfGround({ x: 10.45, z: 9.55 })!;

    p.canvas.dispatchEvent(pointer('pointerdown', faceTo, pen));
    p.canvas.dispatchEvent(pointer('pointermove', { x: faceTo.x + TAP_SLOP_PX / 2, y: faceTo.y }, { ...pen, buttons: 1 }));
    p.shell.session.runTick(performance.now());

    expect(self().facing).toBe(0);
  });

  /** With another button still down, the left one coming up fires no `pointerup`, only a move, wherever the pointer is by then. */
  it('ends a held press when a move of that pointer shows the left button is up, over the play field or not', () => {
    let clock = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => clock);
    const p = playing();
    const pointer = onCanvas(p);
    p.canvas.dispatchEvent(pointer('pointerdown', { x: 170, y: 60 }, { pointerId: 1 }));
    p.canvas.dispatchEvent(pointer('pointermove', { x: 170, y: 60 }, { buttons: 1, pointerId: 1 }));
    // Another device hovering by, or lifting, says nothing about this one's button.
    p.canvas.dispatchEvent(new PointerEvent('pointermove', { buttons: 0, pointerId: 2, bubbles: true }));
    window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 2 }));
    window.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 2 }));
    clock += 200;
    p.shell.session.runTick(clock);
    expect(p.shell.session.predictor.walk?.kind).toBe('steer');

    document.body.dispatchEvent(pointer('pointermove', { x: 170, y: 60 }, { buttons: 2, pointerId: 1 }));
    expect(p.shell.session.predictor.walk?.kind).toBe('path');
  });

  it('walks along a path to the ground a quick press lets go on', () => {
    const p = playing();
    const pointer = onCanvas(p);
    const ground = { x: 170, y: 60 };
    const point = p.shell.scene!.groundPointAt(0.7, -0.2)!;

    p.canvas.dispatchEvent(pointer('pointerdown', ground));
    window.dispatchEvent(pointer('pointerup', ground));

    expect(p.shell.session.predictor.walk).toMatchObject({ kind: 'path', destination: { x: point.x, z: point.z } });
  });

  it('drops the press ring on the ground a press lands on and keeps it there while the walk goes on, and on a body a press walks the player to', () => {
    const p = playing();
    const pointer = onCanvas(p);
    const show = vi.spyOn(p.shell.scene!, 'showPressMarker');
    const lift = vi.spyOn(p.shell.scene!, 'liftPressMarker');
    const ground = { x: 170, y: 60 };
    const point = p.shell.scene!.groundPointAt(0.7, -0.2)!;

    p.canvas.dispatchEvent(pointer('pointerdown', ground));
    window.dispatchEvent(pointer('pointerup', ground));
    expect(show.mock.calls).toEqual([[{ x: point.x, z: point.z }]]);
    expect(lift).not.toHaveBeenCalled();

    p.canvas.dispatchEvent(pointer('pointerdown', p.shell.pagePointOf('self')!));
    window.dispatchEvent(pointer('pointerup', p.shell.pagePointOf('self')!));
    p.shell.session.runTick(performance.now());
    expect(lift.mock.calls).toEqual([[]]);

    show.mockClear();
    lift.mockClear();
    p.deliver(entityFrame({ id: 'monster:1', kind: 'monster', x: 12, z: 10 }));
    const ghost = p.shell.pagePointOf('monster:1')!;
    p.canvas.dispatchEvent(pointer('pointerdown', ghost));
    window.dispatchEvent(pointer('pointerup', ghost));
    expect(p.shell.session.target).toBe('monster:1');
    expect(show.mock.calls).toEqual([[{ x: 12, z: 10 }]]);
    expect(lift.mock.calls).toEqual([[]]);
  });

  it('steers toward the ground under a press held past the hold', () => {
    let clock = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => clock);
    const p = playing();
    const pointer = onCanvas(p);
    const point = p.shell.scene!.groundPointAt(0.7, -0.2)!;

    p.canvas.dispatchEvent(pointer('pointerdown', { x: 170, y: 60 }));
    p.shell.session.runTick(clock + 100);
    expect(p.shell.session.predictor.walk).toBeUndefined();
    clock += 200;
    p.shell.session.runTick(clock);

    expect(p.shell.session.predictor.walk).toEqual({ kind: 'steer', toward: { x: point.x, z: point.z } });
  });

  it.each(['mouse', 'touch', 'pen'])('taps to walk and holds to steer with a %s alike', (pointerType) => {
    let clock = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => clock);
    const p = playing();
    const pointer = onCanvas(p);
    const ground = { x: 170, y: 60 };
    const point = p.shell.scene!.groundPointAt(0.7, -0.2)!;

    p.canvas.dispatchEvent(pointer('pointerdown', ground, { pointerType, pointerId: 1, isPrimary: true }));
    window.dispatchEvent(pointer('pointerup', ground, { pointerType, pointerId: 1, isPrimary: true }));
    expect(p.shell.session.predictor.walk).toMatchObject({ kind: 'path', destination: { x: point.x, z: point.z } });

    p.canvas.dispatchEvent(pointer('pointerdown', ground, { pointerType, pointerId: 2, isPrimary: true }));
    clock += 200;
    p.shell.session.runTick(clock);
    expect(p.shell.session.predictor.walk).toEqual({ kind: 'steer', toward: { x: point.x, z: point.z } });
  });

  it("walks a tap to where it landed, and steers at once a press that wanders past a tap's slop", () => {
    let clock = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => clock);
    const p = playing();
    const pointer = onCanvas(p);
    const landed = p.shell.scene!.groundPointAt(0.7, -0.2)!;
    const touch = { pointerType: 'touch', pointerId: 1, isPrimary: true };

    p.canvas.dispatchEvent(pointer('pointerdown', { x: 170, y: 60 }, touch));
    window.dispatchEvent(pointer('pointermove', { x: 170 + TAP_SLOP_PX - 1, y: 60 }, { ...touch, buttons: 1 }));
    window.dispatchEvent(pointer('pointerup', { x: 170 + TAP_SLOP_PX - 1, y: 60 }, touch));
    expect(p.shell.session.predictor.walk).toMatchObject({ kind: 'path', destination: { x: landed.x, z: landed.z } });

    p.canvas.dispatchEvent(pointer('pointerdown', { x: 170, y: 60 }, touch));
    window.dispatchEvent(pointer('pointermove', { x: 170 + TAP_SLOP_PX + 1, y: 60 }, { ...touch, buttons: 1 }));
    clock += 50;
    p.shell.session.runTick(clock);
    expect(p.shell.session.predictor.walk?.kind).toBe('steer');
    const letGo = p.shell.scene!.groundPointAt((170 + TAP_SLOP_PX + 1) / 100 - 1, -0.2)!;
    window.dispatchEvent(pointer('pointerup', { x: 170 + TAP_SLOP_PX + 1, y: 60 }, touch));
    expect(p.shell.session.predictor.walk).toMatchObject({ kind: 'path', destination: { x: letGo.x, z: letGo.z } });
  });

  it('zooms with a pinch of two fingers and walks with neither', () => {
    let clock = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => clock);
    const p = playing();
    const pointer = onCanvas(p);
    const finger = (pointerId: number) => ({ pointerType: 'touch', pointerId, isPrimary: pointerId === 1 });

    p.canvas.dispatchEvent(pointer('pointerdown', { x: 170, y: 60 }, finger(1)));
    p.canvas.dispatchEvent(pointer('pointerdown', { x: 180, y: 60 }, finger(2)));
    window.dispatchEvent(pointer('pointermove', { x: 182, y: 60 }, { ...finger(2), buttons: 1 }));
    expect(p.shell.session.zoom.factor).toBeCloseTo(1.2, 9);
    clock += 400;
    p.shell.session.runTick(clock);
    window.dispatchEvent(pointer('pointermove', { x: 175, y: 60 }, { ...finger(2), buttons: 1 }));
    expect(p.shell.session.zoom.factor).toBeLessThan(1);
    window.dispatchEvent(pointer('pointerup', { x: 175, y: 60 }, finger(2)));
    window.dispatchEvent(pointer('pointermove', { x: 150, y: 60 }, { ...finger(1), buttons: 1 }));
    clock += 400;
    p.shell.session.runTick(clock);
    window.dispatchEvent(pointer('pointerup', { x: 150, y: 60 }, finger(1)));

    expect(p.shell.session.predictor.walk).toBeUndefined();
    expect(p.shell.controller.entities.get('self')!.position).toEqual({ x: 10, z: 10 });
  });

  /** The finger left steering would otherwise drag the player after a point it no longer means. */
  it('stops a steer where the player stands when a second finger lands', () => {
    let clock = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => clock);
    const p = playing();
    const pointer = onCanvas(p);
    const finger = (pointerId: number) => ({ pointerType: 'touch', pointerId, isPrimary: pointerId === 1 });
    p.canvas.dispatchEvent(pointer('pointerdown', { x: 170, y: 60 }, finger(1)));
    clock += 200;
    p.shell.session.runTick(clock);
    expect(p.shell.session.predictor.walk?.kind).toBe('steer');

    p.canvas.dispatchEvent(pointer('pointerdown', { x: 190, y: 90 }, finger(2)));
    expect(p.shell.session.predictor.walk).toBeUndefined();
    window.dispatchEvent(pointer('pointerup', { x: 190, y: 90 }, finger(2)));
    window.dispatchEvent(pointer('pointermove', { x: 30, y: 20 }, { ...finger(1), buttons: 1 }));
    clock += 400;
    p.shell.session.runTick(clock);
    window.dispatchEvent(pointer('pointerup', { x: 30, y: 20 }, finger(1)));

    expect(p.shell.session.predictor.walk).toBeUndefined();
  });

  it('walks to the ground under their own body on a tap there, and targets nothing', () => {
    const p = playing();
    const pointer = onCanvas(p);
    p.shell.session.predictor.walkTo({ x: 14, z: 10 });
    const own = p.shell.pagePointOf('self')!;

    p.canvas.dispatchEvent(pointer('pointerdown', own));
    window.dispatchEvent(pointer('pointerup', own));

    const rect = p.canvas.getBoundingClientRect();
    const under = p.shell.scene!.groundPointAt(((own.x - rect.left) / rect.width) * 2 - 1, 1 - ((own.y - rect.top) / rect.height) * 2)!;
    expect(p.shell.session.predictor.walk).toMatchObject({ kind: 'path', destination: { x: expect.closeTo(under.x, 6), z: expect.closeTo(under.z, 6) } });
    expect(p.shell.session.target).toBeUndefined();
  });

  describe('the facing', () => {
    const HERE = { x: 10, z: 10 };
    const mouse = { pointerType: 'mouse' };
    let clock: number;

    beforeEach(() => {
      clock = 1000;
      vi.spyOn(performance, 'now').mockImplementation(() => clock);
    });

    /** A frame drawn 0.1 s after the last, which takes what the cursor points at again before it ticks, as the browser's frames do. */
    const frame = (p: ReturnType<typeof playing>): void => {
      clock += 100;
      (p.shell as unknown as { onFrame(timestamp: number): void }).onFrame(clock);
    };
    const pressF = (): boolean => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', code: 'KeyF', cancelable: true }));
    const self = (p: ReturnType<typeof playing>): ClientEntity => p.shell.controller.entities.get('self')!;
    /** The ground under a page point of the canvas `onCanvas` lays out. */
    const groundUnder = (p: ReturnType<typeof playing>, at: { x: number; y: number }): { x: number; z: number } =>
      p.shell.scene!.groundPointAt(at.x / 100 - 1, 1 - at.y / 50)!;
    const heading = (from: { x: number; z: number }, to: { x: number; z: number }): number => headingFromVector(to.x - from.x, to.z - from.z);
    const facings = (p: ReturnType<typeof playing>): number[] => p.sent().flatMap((message) => (message.tag === 'move' ? [message.payload.facing] : []));

    it('aims the freed facing at the ground under the cursor, the point the walk steers to', () => {
      const p = playing();
      const pointer = onCanvas(p);
      const at = { x: 30, y: 20 };

      pressF();
      p.canvas.dispatchEvent(pointer('pointermove', at, mouse));
      frame(p);

      expect(self(p).facing).toBeCloseTo(heading(HERE, groundUnder(p, at)), 6);
    });

    it('faces the walk at full pace with the facing freed and the cursor on the lower body of a player walking up the screen', () => {
      const p = playing();
      const pointer = onCanvas(p);
      const feet = p.shell.pagePointOfGround(HERE)!;
      // A diagonal of the path's grid, so the path runs straight, and up the screen.
      const upScreen = { x: 6, z: 6 };
      self(p).facing = heading(upScreen, HERE);

      pressF();
      p.canvas.dispatchEvent(pointer('pointermove', { x: feet.x, y: feet.y - 1 }, mouse));
      p.shell.session.predictor.walkTo(upScreen);
      frame(p);
      for (let frames = 0; frames < 5; frames += 1) {
        frame(p);
        expect(self(p).facing).toBeCloseTo(heading(HERE, upScreen), 6);
      }

      expect(distance(self(p).position, HERE)).toBeCloseTo(5 * gaitMetersPerSecond('run') * 0.1, 6);
    });

    it('keeps a freed facing with the cursor over their own body, though a body drawn behind it lies under the cursor too', () => {
      const p = playing();
      const pointer = onCanvas(p);
      const feet = p.shell.pagePointOfGround(HERE)!;
      const behind = groundUnder(p, { x: feet.x, y: feet.y - 3 });
      p.deliver(entityFrame({ id: 'monster:1', kind: 'monster', x: behind.x, z: behind.z }));
      const own = p.shell.pagePointOf('self')!;
      expect(p.shell.scene!.entityAt(own.x / 100 - 1, 1 - own.y / 50)).toBe('monster:1');

      pressF();
      p.canvas.dispatchEvent(pointer('pointermove', own, mouse));
      frame(p);

      expect(self(p).facing).toBe(0);
    });

    /** A player with a cap in the bag and the Character window open, and a throw of it from its card, as a mouse opens one from the keyboard. */
    function throwing() {
      const p = playing();
      const pointer = onCanvas(p);
      p.deliver(inventoryFrame(carrying({ bag: [item('cap')] })));
      p.shell.hud.openWindow('character');
      const throwCap = (): void => {
        container.querySelector<HTMLButtonElement>('.hud-window--character [data-place="0"] button')!.click();
        p.press('Drop');
      };
      const thrown = (): number | undefined =>
        p
          .sent()
          .flatMap((message) => (message.tag === 'dropItem' ? [message.payload.heading] : []))
          .at(-1);
      return { p, pointer, throwCap, thrown };
    }

    it("throws from the item card toward the ground or the body under the cursor's last place over the world, reporting the turn first", () => {
      const { p, pointer, throwCap, thrown } = throwing();
      const open = { x: 30, y: 20 };
      const toGround = heading(HERE, groundUnder(p, open));

      pressF();
      p.canvas.dispatchEvent(pointer('pointermove', open, mouse));
      throwCap();
      expect(p.sent().slice(-2)).toEqual([
        { tag: 'move', payload: { x: 10, z: 10, facing: expect.closeTo(toGround, 6), gait: 'jog', placementRevision: 0 } },
        { tag: 'dropItem', payload: { itemId: 'cap-1', heading: expect.closeTo(toGround, 6) } },
      ]);

      p.canvas.dispatchEvent(pointer('pointermove', p.shell.pagePointOf('bren')!, mouse));
      throwCap();
      expect(thrown()).toBeCloseTo(heading(HERE, { x: 11, z: 10 }), 6);
    });

    it("throws coins from the purse's card toward the ground under the cursor's last place over the world", () => {
      const { p, pointer } = throwing();
      p.deliver(inventoryFrame({ ...carrying(), coins: 50 }));
      const open = { x: 30, y: 20 };
      p.canvas.dispatchEvent(pointer('pointermove', open, mouse));
      container.querySelector('.hud-purse')!.dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true, detail: 1 }));
      const amount = container.querySelector<HTMLInputElement>('.amount-card__field')!;
      amount.value = '20';
      amount.dispatchEvent(new Event('input', { bubbles: true }));
      container.querySelector<HTMLButtonElement>('.amount-card .fantasy-button--main')!.click();
      expect(p.sent().at(-1)).toEqual({ tag: 'dropCoins', payload: { amount: 20, heading: expect.closeTo(heading(HERE, groundUnder(p, open)), 6) } });
    });

    it('lights a firework from the bag outdoors, and none in a room', () => {
      const { p } = throwing();
      const lightOne = (): void => {
        const firework = container.querySelector<HTMLButtonElement>('.hud-window--character [data-place="0"] button')!;
        firework.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 1, pointerType: 'mouse', button: 2 }));
        firework.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
      };
      const lit = () => p.sent().filter(({ tag }) => tag === 'useItem');
      p.deliver(inventoryFrame(carrying({ bag: [item('fireworks')] })));
      lightOne();
      expect(lit()).toEqual([{ tag: 'useItem', payload: { itemId: 'fireworks-1' } }]);

      p.deliver(enterSpaceFrame('EdariaInn'));
      p.deliver(sectorFrame(interiorSector('EdariaInn')));
      p.deliver(entityFrame({ x: 5, z: 5 }));
      p.deliver(inventoryFrame(carrying({ bag: [item('fireworks')] })));
      lightOne();
      expect(lit()).toHaveLength(1);
    });

    it('throws from the item card on a finger along the facing, not toward where the finger last touched the world', () => {
      Object.defineProperty(window.navigator, 'maxTouchPoints', { value: 1, configurable: true });
      onTestFinished(() => {
        Object.defineProperty(window.navigator, 'maxTouchPoints', { value: 0, configurable: true });
      });
      const { p, pointer, throwCap, thrown } = throwing();
      const touched = { x: 30, y: 20 };
      const finger = { pointerType: 'touch', pointerId: 1 };

      p.canvas.dispatchEvent(pointer('pointerdown', touched, finger));
      window.dispatchEvent(pointer('pointerup', touched, finger));
      const facing = self(p).facing;
      throwCap();

      expect(thrown()).toBe(facing);
    });

    it('throws an item dragged out of the Character window toward the ground or the body under where it is let go, and along the facing over their own body, reporting the turn first', () => {
      const { p, pointer } = throwing();
      const cap = container.querySelector<HTMLButtonElement>('.hud-window--character [data-place="0"] button')!;
      const carried = { pointerType: 'mouse', pointerId: 1 };
      const dragCap = (onto: { x: number; y: number }): void => {
        const under = vi.spyOn(document, 'elementFromPoint').mockReturnValue(p.canvas);
        cap.dispatchEvent(pointer('pointerdown', { x: 0, y: 0 }, carried));
        document.body.dispatchEvent(pointer('pointermove', onto, carried));
        window.dispatchEvent(pointer('pointerup', onto, carried));
        under.mockRestore();
      };
      const open = { x: 30, y: 20 };
      const toGround = heading(HERE, groundUnder(p, open));
      const toBren = heading(HERE, { x: 11, z: 10 });
      const dropped = (toward: number): SomnioMessage => ({ tag: 'dropItem', payload: { itemId: 'cap-1', heading: expect.closeTo(toward, 6) } });

      dragCap(open);
      expect(p.sent().slice(-2)).toEqual([
        { tag: 'move', payload: { x: 10, z: 10, facing: expect.closeTo(toGround, 6), gait: 'jog', placementRevision: 0 } },
        dropped(toGround),
      ]);
      dragCap(p.shell.pagePointOf('bren')!);
      expect(p.sent().slice(-2)).toEqual([
        { tag: 'move', payload: { x: 10, z: 10, facing: expect.closeTo(toBren, 6), gait: 'jog', placementRevision: 0 } },
        dropped(toBren),
      ]);
      dragCap(p.shell.pagePointOf('self')!);
      expect(p.sent().slice(-2)).toEqual([dropped(toBren), dropped(toBren)]);
    });

    it("keeps a held facing on the throw's heading with nothing targeted as the cursor moves, and turns it back to a target", () => {
      const { p, pointer, throwCap, thrown } = throwing();
      const open = { x: 30, y: 20 };
      const toGround = heading(HERE, groundUnder(p, open));

      p.canvas.dispatchEvent(pointer('pointermove', open, mouse));
      throwCap();
      p.canvas.dispatchEvent(pointer('pointermove', p.shell.pagePointOf('bren')!, mouse));
      frame(p);
      expect([thrown(), self(p).facing]).toEqual([expect.closeTo(toGround, 6), expect.closeTo(toGround, 6)]);

      p.shell.session.selectEntity('bren');
      p.canvas.dispatchEvent(pointer('pointermove', open, mouse));
      throwCap();
      frame(p);
      expect([thrown(), self(p).facing]).toEqual([expect.closeTo(toGround, 6), expect.closeTo(heading(HERE, { x: 11, z: 10 }), 6)]);
    });

    it('frees the facing to the cursor on F and holds it again on the lock button, with nothing targeted, the next frame reporting each turn', () => {
      const p = playing();
      const pointer = onCanvas(p);
      const lock = container.querySelector<HTMLButtonElement>('.hud-slot--lock')!;
      const [first, second] = [
        { x: 30, y: 20 },
        { x: 170, y: 60 },
      ];
      frame(p);
      expect(facings(p)).toEqual([0]);
      p.canvas.dispatchEvent(pointer('pointermove', first, mouse));
      frame(p);
      expect(facings(p)).toEqual([0]);

      pressF();
      frame(p);
      expect(facings(p)).toEqual([0, expect.closeTo(heading(HERE, groundUnder(p, first)), 6)]);
      expect([lock.disabled, lock.getAttribute('aria-pressed')]).toEqual([false, 'false']);

      lock.click();
      p.canvas.dispatchEvent(pointer('pointermove', second, mouse));
      frame(p);
      expect(facings(p)).toHaveLength(2);
      expect(lock.getAttribute('aria-pressed')).toBe('true');

      lock.click();
      frame(p);
      expect(facings(p).slice(1)).toEqual([expect.closeTo(heading(HERE, groundUnder(p, first)), 6), expect.closeTo(heading(HERE, groundUnder(p, second)), 6)]);
    });

    it("frees and holds a finger's facing on the lock orb, enabled with nothing targeted, turning to the target only while held", () => {
      Object.defineProperty(window.navigator, 'maxTouchPoints', { value: 1, configurable: true });
      onTestFinished(() => {
        Object.defineProperty(window.navigator, 'maxTouchPoints', { value: 0, configurable: true });
      });
      const p = playing();
      p.deliver(entityFrame({ id: 'monster:1', kind: 'monster', x: 8, z: 12 }));
      const orb = container.querySelector<HTMLButtonElement>('.hud-orb--lock')!;
      frame(p);
      expect([orb.disabled, orb.getAttribute('aria-pressed'), facings(p)]).toEqual([false, 'true', [0]]);

      orb.click();
      expect([p.shell.session.facingFree, orb.getAttribute('aria-pressed')]).toEqual([true, 'false']);
      p.shell.session.selectEntity('monster:1');
      frame(p);
      expect([p.shell.session.gazeLocked, p.tags()]).toEqual([false, ['move', 'target']]);

      orb.click();
      frame(p);
      expect([p.shell.session.gazeLocked, orb.getAttribute('aria-pressed')]).toEqual([true, 'true']);
      expect(facings(p)).toEqual([0, expect.closeTo(heading(HERE, { x: 8, z: 12 }), 6)]);
    });

    it('keeps a freed facing through a door, facing the cursor in the space it leads to', () => {
      const p = playing();
      const pointer = onCanvas(p);
      const lock = container.querySelector<HTMLButtonElement>('.hud-slot--lock')!;
      const at = { x: 30, y: 20 };
      pressF();
      p.canvas.dispatchEvent(pointer('pointermove', at, mouse));
      frame(p);

      p.deliver(enterSpaceFrame('Hall'));
      p.deliver(sectorFrame(interiorSector('Hall')));
      p.deliver(entityFrame({ x: 5, z: 5 }));
      frame(p);
      frame(p);

      expect([p.shell.session.facingFree, lock.getAttribute('aria-pressed')]).toEqual([true, 'false']);
      expect(self(p).facing).toBeCloseTo(heading({ x: 5, z: 5 }, groundUnder(p, at)), 6);
    });
  });

  describe('the emotes, the seats, and sheathing', () => {
    const mouse = { pointerType: 'mouse' };
    let clock: number;

    beforeEach(() => {
      clock = 1000;
      vi.spyOn(performance, 'now').mockImplementation(() => clock);
    });

    /** A frame drawn 0.1 s after the last, through the shell's frame callback. */
    const frame = (p: ReturnType<typeof playing>): void => {
      clock += 100;
      (p.shell as unknown as { onFrame(timestamp: number): void }).onFrame(clock);
    };
    const key = (type: 'keydown' | 'keyup', letter: string): boolean =>
      window.dispatchEvent(new KeyboardEvent(type, { key: letter, code: `Key${letter.toUpperCase()}`, cancelable: true }));
    const wheel = (): HTMLElement => container.querySelector<HTMLElement>('.hud-wheel')!;
    const wheelOpen = (): boolean => !wheel().classList.contains('hidden');
    const spokes = (): string[] => [...wheel().querySelectorAll('.hud-wheel__spoke')].map((node) => node.textContent ?? '');
    /** How far the open wheel is scaled down to fit the window. */
    const wheelScale = (): number => Number(/scale\((.+)\)/.exec(wheel().style.transform)?.[1]);
    /** Where a spoke of the open wheel stands on the page as the page draws it, scaled with the wheel, or the wheel's middle. */
    const spokePoint = (label: string): { x: number; y: number } => {
      const spoke = [...wheel().querySelectorAll<HTMLElement>('.hud-wheel__spoke')].find((node) => node.textContent === label);
      const offset = (side: 'left' | 'top'): number => (spoke === undefined ? 0 : parseFloat(spoke.style[side]) * wheelScale());
      return { x: parseFloat(wheel().style.left) + offset('left'), y: parseFloat(wheel().style.top) + offset('top') };
    };
    /** Moves the pointer onto a spoke of the open wheel as the page draws it, or onto the wheel's middle. */
    const pointAt = (label: string): void => {
      const { x: clientX, y: clientY } = spokePoint(label);
      window.dispatchEvent(new PointerEvent('pointermove', { clientX, clientY, pointerType: 'mouse' }));
    };
    /** The emotes' places, on the wheel's outer ring and in the Emotes window, in their order, with Stand up in `standing`'s place when given. */
    const emotePlaces = (standing?: string): string[] =>
      ['Wave', 'Cheer', 'Bow', 'Salute', 'Point', 'Laugh', 'Cry', 'Dance', 'Kneel', 'Sit', 'Lie down', 'Push-ups', 'Sit-ups'].map((label) =>
        label === standing ? 'Stand up' : label,
      );
    /** What the player asked of their body. */
    const asked = (p: ReturnType<typeof playing>): SomnioMessage[] => p.sent().filter(({ tag }) => ['emote', 'stand', 'sheathe', 'takeSeat'].includes(tag));
    const posture = (p: ReturnType<typeof playing>, next: Posture): void => p.deliver({ tag: 'posture', payload: { entityId: 'self', posture: next } });

    describe('the wheel', () => {
      it('opens round the player on E and does the emote the pointer points at as E comes up, and nothing over its middle or before the pointer moves', () => {
        const p = playing();
        onCanvas(p);
        key('keydown', 'e');
        expect(wheelOpen()).toBe(true);
        expect(spokes()).toEqual([...emotePlaces(), 'Sheathe', 'Swap', 'Push', 'Drag', 'Follow']);
        pointAt('Cheer');
        expect(wheel().querySelector('.hud-wheel__spoke--lit')?.textContent).toBe('Cheer');
        key('keyup', 'e');
        expect([wheelOpen(), asked(p)]).toEqual([false, [{ tag: 'emote', payload: { emoteId: 'cheer' } }]]);

        key('keydown', 'e');
        pointAt('Wave');
        pointAt('middle');
        key('keyup', 'e');
        key('keydown', 'e');
        key('keyup', 'e');
        expect([wheelOpen(), asked(p)]).toEqual([false, [{ tag: 'emote', payload: { emoteId: 'cheer' } }]]);
      });

      it("follows how the body stands with every spoke in its place: Stand up in the pose held's, and Sheathe turning to Draw, while it is open too", () => {
        const p = playing();
        onCanvas(p);
        posture(p, { pose: 'sitting', facing: 0 });
        key('keydown', 'e');
        expect(spokes()).toEqual([...emotePlaces('Sit'), 'Sheathe', 'Swap', 'Push', 'Drag', 'Follow']);
        posture(p, { pose: 'sitting', facing: 0, sheathed: true });
        expect(spokes()).toEqual([...emotePlaces('Sit'), 'Draw', 'Swap', 'Push', 'Drag', 'Follow']);
        posture(p, { pose: 'pushups', sheathed: true });
        expect(spokes()).toEqual([...emotePlaces('Push-ups'), 'Draw', 'Swap', 'Push', 'Drag', 'Follow']);
        posture(p, { pose: 'kneeling', sheathed: true });
        expect(spokes()).toEqual([...emotePlaces('Kneel'), 'Draw', 'Swap', 'Push', 'Drag', 'Follow']);
        pointAt('Stand up');
        key('keyup', 'e');
        expect(asked(p)).toEqual([{ tag: 'stand', payload: {} }]);

        key('keydown', 'e');
        pointAt('Draw');
        key('keyup', 'e');
        expect(asked(p).at(-1)).toEqual({ tag: 'sheathe', payload: {} });
      });

      it.each([
        ['Escape', () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }))],
        ['a lost window focus', () => window.dispatchEvent(new Event('blur'))],
        ['the chat taking the keyboard', () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }))],
      ])('closes choosing nothing on %s before E comes up', (_, close) => {
        const p = playing();
        onCanvas(p);
        p.shell.session.selectEntity('bren');
        key('keydown', 'e');
        pointAt('Wave');
        close();
        expect(wheelOpen()).toBe(false);
        key('keyup', 'e');
        expect(asked(p)).toEqual([]);
        // Whatever closed the wheel took nothing else away: the target stays.
        expect(p.shell.session.target).toBe('bren');
      });

      it('closes choosing nothing as the loading cover rises before E comes up', () => {
        const p = playing();
        onCanvas(p);
        key('keydown', 'e');
        pointAt('Wave');
        const covered = vi.spyOn(p.shell.controller, 'loadingCovered', 'get').mockReturnValue(true);
        p.shell.render();
        expect(wheelOpen()).toBe(false);
        covered.mockReturnValue(false);
        key('keyup', 'e');
        expect(asked(p)).toEqual([]);
      });

      it('holds a freed facing as it was while open, whatever the cursor does, and lets it follow again once closed', () => {
        const p = playing();
        const pointer = onCanvas(p);
        // The wheel opens at (236, 236), kept whole in the window, so the second point lights Sheathe, which holds no facing as a pose does.
        const [first, second] = [
          { x: 30, y: 20 },
          { x: 192, y: 114 },
        ];
        key('keydown', 'f');
        p.canvas.dispatchEvent(pointer('pointermove', first, mouse));
        frame(p);
        const facing = p.shell.controller.entities.get('self')!.facing;

        key('keydown', 'e');
        p.canvas.dispatchEvent(pointer('pointermove', second, mouse));
        frame(p);
        expect(p.shell.controller.entities.get('self')!.facing).toBe(facing);

        key('keyup', 'e');
        frame(p);
        expect(p.shell.controller.entities.get('self')!.facing).not.toBe(facing);
      });

      /** Where the open wheel stands on the page. */
      const wheelAt = (): { x: number; y: number } => ({ x: parseFloat(wheel().style.left), y: parseFloat(wheel().style.top) });
      /** Moves the pointer to a point of the page, with the wheel open or not. */
      const pointerTo = (x: number, y: number): boolean =>
        window.dispatchEvent(new PointerEvent('pointermove', { clientX: x, clientY: y, pointerType: 'mouse' }));
      /** Bren standing within touch of the player, east of them, or lying fallen there. */
      const brenInTouch = (p: ReturnType<typeof playing>, condition: 'hale' | 'fallen' = 'hale'): void => {
        p.deliver(entityFrame({ id: 'bren', name: 'Bren', x: 10.8, z: 10, condition }));
        p.shell.session.selectEntity('bren');
      };
      const hub = (): string => wheel().querySelector('.hud-wheel__hub')!.textContent ?? '';
      const grayed = (): string[] => [...wheel().querySelectorAll('.hud-wheel__spoke--off')].map((node) => node.textContent ?? '');
      const moves = (p: ReturnType<typeof playing>): SomnioMessage[] => p.sent().filter(({ tag }) => ['swap', 'push', 'drag'].includes(tag));

      it("opens round the cursor, kept whole inside the window, and round the player's body before any pointer is seen", () => {
        const p = playing();
        vi.spyOn(p.canvas, 'getBoundingClientRect').mockReturnValue(new DOMRect(300, 200, 400, 300));
        key('keydown', 'e');
        const body = p.shell.pagePointOf('self')!;
        expect([wheelAt().x, wheelAt().y]).toEqual([expect.closeTo(body.x, 3), expect.closeTo(body.y, 3)]);
        key('keyup', 'e');

        pointerTo(600, 420);
        key('keydown', 'e');
        expect(wheelAt()).toEqual({ x: 600, y: 420 });
        key('keyup', 'e');

        // Its disc reaches 236 px from its middle.
        pointerTo(window.innerWidth - 10, 20);
        key('keydown', 'e');
        expect([wheelAt(), wheelScale()]).toEqual([{ x: window.innerWidth - 236, y: 236 }, 1]);
      });

      /** Each spoke's ring, by its distance from the middle, and its place clockwise from the top, in degrees. */
      const places = (): Record<string, [number, number]> =>
        Object.fromEntries(
          [...wheel().querySelectorAll<HTMLElement>('.hud-wheel__spoke')].map((node) => {
            const [x, y] = [parseFloat(node.style.left), parseFloat(node.style.top)];
            const degrees = (Math.atan2(y, x) * 180) / Math.PI;
            return [node.textContent ?? '', [Math.round(Math.hypot(x, y)), Math.round((degrees + 450) % 360)]];
          }),
        );

      it("lays out Sheathe and the moves on an inner ring and the emotes on an outer one, each clockwise from the top, Let go in Drag's while dragging", () => {
        const p = playing();
        onCanvas(p);
        const inner = { Sheathe: [98, 0], Swap: [98, 72], Push: [98, 144], Follow: [98, 288] };
        const outer = Object.fromEntries(emotePlaces().map((label, index) => [label, [182, Math.round((index * 360) / 13)]]));
        key('keydown', 'e');
        expect(places()).toEqual({ ...outer, ...inner, Drag: [98, 216] });
        expect(outer).toMatchObject({ Wave: [182, 0], Bow: [182, 55], Kneel: [182, 222], 'Sit-ups': [182, 332] });
        key('keyup', 'e');

        brenInTouch(p, 'fallen');
        p.deliver({ tag: 'held', payload: { targetId: 'bren', holderId: 'self', taken: true } });
        key('keydown', 'e');
        expect(places()).toEqual({ ...outer, ...inner, 'Let go': [98, 216] });
      });

      it("puts Stand up in Kneel's place on the outer ring while kneeling", () => {
        const p = playing();
        onCanvas(p);
        posture(p, { pose: 'kneeling' });
        key('keydown', 'e');
        expect(places()).toMatchObject({ 'Stand up': [182, 222], Dance: [182, 194], Sit: [182, 249] });
        expect(places()).not.toHaveProperty('Kneel');
      });

      /** What the open wheel lights with the pointer `distance` px from its middle on the page, `degrees` clockwise from the top. */
      const litAt = (distance: number, degrees: number): string | undefined => {
        const middle = wheelAt();
        const radians = ((degrees - 90) * Math.PI) / 180;
        pointerTo(middle.x + Math.cos(radians) * distance, middle.y + Math.sin(radians) * distance);
        return wheel().querySelector('.hud-wheel__spoke--lit')?.textContent ?? undefined;
      };

      it('lights the ring the pointer stands at by its distance from the middle, inside 140 px the inner, and the place of that ring nearest its direction', () => {
        const p = playing();
        onCanvas(p);
        key('keydown', 'e');
        expect([litAt(45, 0), litAt(47, 0), litAt(139, 0), litAt(141, 0), litAt(400, 0)]).toEqual([undefined, 'Sheathe', 'Sheathe', 'Wave', 'Wave']);
        // At 72°, Swap's direction, the outer ring's nearest place is Salute's, 83°, rather than Bow's, 55°.
        expect([litAt(98, 72), litAt(182, 72), litAt(182, 107), litAt(98, 107)]).toEqual(['Swap', 'Salute', 'Point', 'Swap']);
        // The inner ring's places lie 72° apart, so each takes the 36° either side of it.
        expect([litAt(98, 109), litAt(98, 323), litAt(98, 325)]).toEqual(['Push', 'Follow', 'Sheathe']);
      });

      it('scales down to fit a window too short for it, its hub and the split between its rings with it, still pointing at every place', () => {
        const p = playing();
        onCanvas(p);
        const { innerWidth, innerHeight } = window;
        layOut(1280, 350);
        try {
          pointerTo(640, 20);
          key('keydown', 'e');
          const scale = wheelScale();
          expect([scale, wheelAt()]).toEqual([expect.closeTo(350 / 472, 6), { x: 640, y: 175 }]);
          const labels = spokes();
          expect(labels).toHaveLength(18);
          for (const label of labels) {
            // Each spoke, 76 px across before the wheel is scaled, stands whole inside the window.
            const { y } = spokePoint(label);
            expect(y - 38 * scale).toBeGreaterThan(-1e-9);
            expect(y + 38 * scale).toBeLessThan(350 + 1e-9);
            pointAt(label);
            expect(wheel().querySelector('.hud-wheel__spoke--lit')?.textContent).toBe(label);
          }
          expect([litAt(45 * scale, 0), litAt(47 * scale, 0), litAt(139 * scale, 0), litAt(141 * scale, 0)]).toEqual([undefined, 'Sheathe', 'Sheathe', 'Wave']);
        } finally {
          layOut(innerWidth, innerHeight);
        }
      });

      it("offers every move, grayed out with why until it can be made, and Let go in Drag's place while dragging", () => {
        const p = playing();
        onCanvas(p);
        const own = [...emotePlaces(), 'Sheathe'];
        key('keydown', 'e');
        p.shell.session.selectEntity(PUGNAX);
        expect([spokes(), grayed()]).toEqual([
          [...own, 'Swap', 'Push', 'Drag', 'Follow'],
          ['Swap', 'Push', 'Drag', 'Follow'],
        ]);
        pointAt('Swap');
        expect(hub()).toBe('Target another dreamer first.');
        brenInTouch(p);
        expect(grayed()).toEqual(['Drag']);
        pointAt('Drag');
        expect(hub()).toBe('Only the fallen can be dragged.');
        p.deliver({ tag: 'condition', payload: { entityId: 'bren', condition: 'fallen' } });
        frame(p);
        expect([spokes(), grayed()]).toEqual([
          [...own, 'Swap', 'Push', 'Drag', 'Follow'],
          ['Swap', 'Push'],
        ]);

        p.deliver({ tag: 'held', payload: { targetId: 'bren', holderId: 'self', taken: true } });
        expect([spokes(), grayed()]).toEqual([
          [...own, 'Swap', 'Push', 'Let go', 'Follow'],
          ['Swap', 'Push', 'Follow'],
        ]);
        p.shell.session.clearTarget();
        expect([spokes(), grayed()]).toEqual([
          [...own, 'Swap', 'Push', 'Let go', 'Follow'],
          ['Swap', 'Push', 'Follow'],
        ]);
        pointAt('Let go');
        key('keyup', 'e');
        expect(moves(p)).toEqual([{ tag: 'drag', payload: { on: false } }]);
      });

      it('names the spoke lit in the hub, or says why it is grayed out, and does nothing on one that is', () => {
        const p = playing();
        onCanvas(p);
        brenInTouch(p, 'fallen');
        key('keydown', 'e');
        expect(hub()).toBe('Let go of E to choose');
        pointAt('Swap');
        expect([wheel().querySelector('.hud-wheel__spoke--lit')?.textContent, hub()]).toEqual(['Swap', 'Bren lies fallen. Drag them instead.']);
        key('keyup', 'e');
        expect(moves(p)).toEqual([]);

        key('keydown', 'e');
        pointAt('Drag');
        expect(hub()).toBe('Drag');
        key('keyup', 'e');
        expect(moves(p)).toEqual([{ tag: 'drag', payload: { on: true, targetId: 'bren' } }]);
      });

      it('grays Sheathe out while slot 1 attacks, saying so in the hub, and leaves Z and Y doing nothing', () => {
        const p = playing();
        onCanvas(p);
        p.deliver(entityFrame({ id: 'monster:1', kind: 'monster', x: 14, z: 10 }));
        p.shell.session.selectEntity('monster:1');
        p.shell.session.toggleEngage();
        key('keydown', 'e');
        expect(grayed()).toEqual(['Sheathe', 'Swap', 'Push', 'Drag', 'Follow']);
        pointAt('Sheathe');
        expect(hub()).toBe('Not while attacking');
        key('keyup', 'e');
        key('keydown', 'z');
        key('keydown', 'y');
        expect(asked(p)).toEqual([]);

        p.deliver({ tag: 'posture', payload: { entityId: 'self', posture: { sheathed: true } } });
        key('keydown', 'e');
        expect([spokes(), grayed()]).toEqual([
          [...emotePlaces(), 'Draw', 'Swap', 'Push', 'Drag', 'Follow'],
          ['Swap', 'Push', 'Drag', 'Follow'],
        ]);
        pointAt('Draw');
        key('keyup', 'e');
        expect(asked(p)).toEqual([{ tag: 'sheathe', payload: {} }]);

        p.deliver({ tag: 'posture', payload: { entityId: 'self', posture: {} } });
        p.shell.session.toggleEngage();
        key('keydown', 'e');
        expect(grayed()).toEqual(['Swap', 'Push', 'Drag', 'Follow']);
        pointAt('Sheathe');
        key('keyup', 'e');
        expect(asked(p)).toEqual([
          { tag: 'sheathe', payload: {} },
          { tag: 'sheathe', payload: {} },
        ]);
      });

      it('offers Sheathe while slot 1 mends a dreamer', () => {
        const p = playing();
        onCanvas(p);
        p.deliver(progressionFrame('healer', { touch: 1 }));
        p.deliver(inventoryFrame(carrying({ worn: [item('moonstone')] })));
        p.deliver(entityFrame({ id: 'bren', name: 'Bren', x: 10.8, z: 10, condition: 'wounded' }));
        p.shell.session.selectEntity('bren');
        p.shell.session.toggleEngage();
        expect(p.shell.session.engageAction()).toBe('mend');
        key('keydown', 'e');
        expect(grayed()).not.toContain('Sheathe');
        pointAt('Sheathe');
        key('keyup', 'e');
        expect(asked(p)).toEqual([{ tag: 'sheathe', payload: {} }]);
      });

      it('counts a cooldown down in the hub and lights its spoke as it runs out under a still pointer', () => {
        const p = playing();
        onCanvas(p);
        brenInTouch(p);
        p.deliver({ tag: 'cooldowns', payload: { globalSeconds: 0, cooldowns: [], moves: { pushSeconds: 2 } } });
        key('keydown', 'e');
        pointAt('Push');
        expect([grayed(), hub()]).toEqual([['Push', 'Drag'], 'Ready in 2 s']);
        for (let frames = 0; frames < 10; frames += 1) frame(p);
        expect([grayed(), hub()]).toEqual([['Push', 'Drag'], 'Ready in 1 s']);
        for (let frames = 0; frames < 10; frames += 1) frame(p);
        expect([grayed(), hub(), wheel().querySelector('.hud-wheel__spoke--lit')?.textContent]).toEqual([['Drag'], 'Push', 'Push']);
        key('keyup', 'e');
        expect(moves(p)).toEqual([{ tag: 'push', payload: { targetId: 'bren' } }]);
      });

      const follows = (p: ReturnType<typeof playing>): SomnioMessage[] => p.sent().filter(({ tag }) => tag === 'follow');
      const START = { tag: 'follow', payload: { on: true, leaderId: 'bren' } };
      const STOP = { tag: 'follow', payload: { on: false } };
      /** Chooses a spoke of the wheel by E. */
      const choose = (label: string): void => {
        key('keydown', 'e');
        pointAt(label);
        key('keyup', 'e');
      };

      it('follows the dreamer targeted from its place, which reads Stop following while they follow, grayed with its cooldown after a start and a stop', () => {
        const p = playing();
        onCanvas(p);
        p.shell.session.selectEntity('bren');
        p.deliver({ tag: 'followed', payload: { name: 'Bren', on: true } });
        key('keydown', 'e');
        pointAt('Follow');
        expect([grayed(), hub()]).toEqual([['Drag', 'Follow'], 'Bren is following you.']);
        key('keyup', 'e');
        expect(follows(p)).toEqual([]);

        p.deliver({ tag: 'followed', payload: { name: 'Bren', on: false } });
        choose('Follow');
        expect(follows(p)).toEqual([START]);
        key('keydown', 'e');
        expect(spokes().at(-1)).toBe('Stop fol\u00adlowing');
        key('keyup', 'e');
        choose('Stop fol\u00adlowing');
        expect(follows(p)).toEqual([START, STOP]);

        key('keydown', 'e');
        pointAt('Follow');
        expect([grayed(), hub()]).toEqual([['Drag', 'Follow'], 'Ready in 5 s']);
      });

      it('keeps following as Sheathe is chosen', () => {
        const p = playing();
        onCanvas(p);
        p.deliver(entityFrame({ id: 'bren', name: 'Bren', x: 10, z: 11.5 }));
        p.shell.session.selectEntity('bren');
        choose('Follow');
        choose('Sheathe');
        expect(p.sent().filter(({ tag }) => tag === 'sheathe')).toEqual([{ tag: 'sheathe', payload: {} }]);
        expect(follows(p)).toEqual([START]);
      });

      it.each<[string, (p: ReturnType<typeof playing>) => void]>([
        ['autorun', () => key('keydown', 't')],
        [
          'the pickup queue',
          (p) => {
            p.deliver({ tag: 'loot', payload: { lootId: 'far', x: 5, z: 13, contents: { kind: 'trophy', monsterKind: 'ghost' } } });
            key('keydown', 'g');
          },
        ],
      ])('ends %s as Follow is chosen, and Follow as a move is chosen', (_label, drive) => {
        const p = playing();
        onCanvas(p);
        // Bren stands just ahead, so the player stands behind him already and Follow walks nowhere.
        p.deliver(entityFrame({ id: 'bren', name: 'Bren', x: 10, z: 11.5 }));
        p.shell.session.selectEntity('bren');
        drive(p);
        choose('Follow');
        for (let frames = 0; frames < 40; frames += 1) frame(p);
        expect(p.shell.session.predictor.walk?.kind).not.toBe('autorun');
        expect(p.sent().filter(({ tag }) => tag === 'pickUp')).toEqual([]);
        expect(follows(p)).toEqual([START]);

        choose('Swap');
        expect(follows(p)).toEqual([START, STOP]);
      });
    });

    it.each([
      ['en-US', ['Aurel follows you.', 'Aurel stopped following you.']],
      ['de-DE', ['Aurel folgt dir.', 'Aurel folgt dir nicht mehr.']],
    ])('tells the leader in %s chat as a dreamer out of view starts and stops following them', (language, lines) => {
      vi.spyOn(navigator, 'languages', 'get').mockReturnValue([language]);
      onTestFinished(() => setLocale('en'));
      const p = playing();
      p.deliver({ tag: 'followed', payload: { name: 'Aurel', on: true } });
      p.deliver({ tag: 'followed', payload: { name: 'Aurel', on: false } });
      p.shell.render();
      expect([...container.querySelectorAll('.chat-scrollback .chat-line')].map((node) => node.textContent).slice(-2)).toEqual(lines);
    });

    it('sends a sheathe for each press of Z or Y, the key beside X on either keyboard', () => {
      const p = playing();
      key('keydown', 'z');
      key('keydown', 'z');
      key('keydown', 'y');
      expect(asked(p)).toEqual([
        { tag: 'sheathe', payload: {} },
        { tag: 'sheathe', payload: {} },
        { tag: 'sheathe', payload: {} },
      ]);
    });

    it('sits on X, and stands on X while posed', () => {
      const p = playing();
      key('keydown', 'x');
      posture(p, { pose: 'sitting', facing: 0 });
      key('keydown', 'x');
      expect(asked(p)).toEqual([
        { tag: 'emote', payload: { emoteId: 'sit' } },
        { tag: 'stand', payload: {} },
      ]);
    });

    it('leaves a walk going on Z and on a wave from the wheel', () => {
      const p = playing();
      const pointer = onCanvas(p);
      p.canvas.dispatchEvent(pointer('pointerdown', { x: 170, y: 60 }, mouse));
      window.dispatchEvent(pointer('pointerup', { x: 170, y: 60 }, mouse));
      const walk = p.shell.session.predictor.walk;
      expect(walk).toMatchObject({ kind: 'path' });

      key('keydown', 'z');
      key('keydown', 'e');
      pointAt('Wave');
      key('keyup', 'e');
      expect(asked(p)).toEqual([
        { tag: 'sheathe', payload: {} },
        { tag: 'emote', payload: { emoteId: 'wave' } },
      ]);
      expect(p.shell.session.predictor.walk).toBe(walk);
    });

    it('lets go of a press held on the ground before sitting on X, so the player steers no more', () => {
      const p = playing();
      const pointer = onCanvas(p);
      p.canvas.dispatchEvent(pointer('pointerdown', { x: 170, y: 60 }, mouse));
      clock += HOLD_TO_STEER_MS + 20;
      p.shell.session.runTick(clock);
      expect(p.shell.session.predictor.walk).toMatchObject({ kind: 'steer' });

      key('keydown', 'x');
      expect([p.shell.session.predictor.walk, p.shell.session.groundPressHeld]).toEqual([undefined, false]);
      expect(asked(p)).toEqual([{ tag: 'emote', payload: { emoteId: 'sit' } }]);
      clock += 100;
      p.shell.session.runTick(clock);
      expect(p.shell.session.predictor.walk).toBeUndefined();
    });

    describe('a seat', () => {
      const chairMeadow = outdoorSector('Meadow', { x: 0, z: 0 }, { placements: [{ id: 'chair-1', modelId: 'chair', x: 14, z: 10, yaw: 0, elevation: 0 }] });
      const CHAIR = { sector: 'Meadow', placementId: 'chair-1', place: 0 };

      it('shows a stool at the cursor over a seat', () => {
        const p = playing(chairMeadow);
        const { rest, cursor } = resting(p);
        rest(p.shell.pagePointOfSeat(CHAIR)!);
        expect(cursor()).toBe('cursor-stool');
        rest({ x: 30, y: 20 });
        expect(cursor()).toBe('cursor-point');
      });

      it('walks onto the place to sit on a left press, and does nothing on a right press', () => {
        const p = playing(chairMeadow);
        const pointer = onCanvas(p);
        const seat = p.shell.controller.world!.seats.find(({ ref }) => ref.placementId === 'chair-1')!;
        p.canvas.dispatchEvent(pointer('pointerdown', p.shell.pagePointOfSeat(CHAIR)!, { button: 2, buttons: 2, pointerType: 'mouse' }));
        expect([p.shell.session.predictor.walk, p.sent()]).toEqual([undefined, []]);

        p.canvas.dispatchEvent(pointer('pointerdown', p.shell.pagePointOfSeat(CHAIR)!, mouse));
        window.dispatchEvent(pointer('pointerup', p.shell.pagePointOfSeat(CHAIR)!, mouse));
        // The player stands west of the chair, so the walk heads for its west side.
        const [east, west] = seat.entries;
        expect(west!.point.x).toBeLessThan(east!.point.x);
        expect(p.shell.session.predictor.walk).toMatchObject({ kind: 'path', destination: west!.point });
      });
    });

    it("sends an emote from a finger's Emotes window, which the sheet opens", () => {
      Object.defineProperty(window.navigator, 'maxTouchPoints', { value: 1, configurable: true });
      onTestFinished(() => {
        Object.defineProperty(window.navigator, 'maxTouchPoints', { value: 0, configurable: true });
      });
      const p = playing();
      container.querySelector<HTMLButtonElement>('button[aria-label="Menu"]')!.click();
      [...container.querySelectorAll<HTMLButtonElement>('.hud-sheet button')].find((node) => node.textContent === 'Emotes')!.click();
      p.press('Wave');
      expect([asked(p), p.shell.hud.isWindowOpen('emotes')]).toEqual([[{ tag: 'emote', payload: { emoteId: 'wave' } }], true]);
    });

    it("lists the moves on the target under their own heading in a finger's Emotes window, a refused one grayed out with a tip saying why", () => {
      Object.defineProperty(window.navigator, 'maxTouchPoints', { value: 1, configurable: true });
      onTestFinished(() => {
        Object.defineProperty(window.navigator, 'maxTouchPoints', { value: 0, configurable: true });
      });
      const p = playing();
      p.deliver(entityFrame({ id: 'bren', name: 'Bren', x: 10.8, z: 10, condition: 'fallen' }));
      p.shell.session.selectEntity('bren');
      container.querySelector<HTMLButtonElement>('button[aria-label="Menu"]')!.click();
      [...container.querySelectorAll<HTMLButtonElement>('.hud-sheet button')].find((node) => node.textContent === 'Emotes')!.click();
      const emotes = container.querySelector('.hud-window--emotes')!;
      const listed = (): string[] => [...emotes.querySelectorAll('.hud-emote, .hud-emotes__heading')].map((node) => node.textContent ?? '');
      const button = (label: string): HTMLButtonElement =>
        [...emotes.querySelectorAll<HTMLButtonElement>('.hud-emote')].find((node) => node.textContent === label)!;
      const tip = (label: string): string[] => {
        button(label).dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerId: 1, pointerType: 'mouse' }));
        const shown = container.querySelector('[role="tooltip"]')!;
        return [...shown.querySelectorAll('.hud-tip__title, .hud-tip__warning')].map((node) => node.textContent ?? '');
      };
      const own = [...emotePlaces(), 'Sheathe'];
      expect(listed()).toEqual([...own, 'On your target', 'Swap', 'Push', 'Drag', 'Follow']);
      expect([button('Swap').disabled, button('Push').disabled, button('Drag').disabled]).toEqual([true, true, false]);
      expect(tip('Push')).toEqual(['Push', 'Bren lies fallen. Drag them instead.']);
      p.press('Drag');
      expect(p.sent().at(-1)).toEqual({ tag: 'drag', payload: { on: true, targetId: 'bren' } });

      p.deliver({ tag: 'held', payload: { targetId: 'bren', holderId: 'self', taken: true } });
      expect(listed()).toEqual([...own, 'On your target', 'Swap', 'Push', 'Let go', 'Follow']);
      expect(tip('Push')).toEqual(['Push', 'Not while dragging']);
      p.press('Let go');
      expect(p.sent().at(-1)).toEqual({ tag: 'drag', payload: { on: false } });

      p.shell.session.clearTarget();
      expect(listed()).toEqual([...own, 'On your target', 'Swap', 'Push', 'Let go', 'Follow']);
      p.deliver({ tag: 'held', payload: { targetId: 'bren' } });
      expect(listed()).toEqual([...own, 'On your target', 'Swap', 'Push', 'Drag', 'Follow']);
      expect([button('Swap').disabled, button('Push').disabled, button('Drag').disabled]).toEqual([true, true, true]);
      expect(tip('Drag')).toEqual(['Drag', 'Target another dreamer first.']);
    });
  });

  it('clears the target on Escape, and opens the menu only on the next', () => {
    const p = playing();
    p.deliver(progressionFrame('healer', { touch: 1 }));
    p.shell.session.selectEntity('bren');
    const escape = (): boolean => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));

    escape();
    expect(p.shell.session.target).toBeUndefined();
    expect(p.shell.controller.presentedOverlay).toBeUndefined();
    escape();
    expect(p.shell.controller.presentedOverlay?.kind).toBe('gameMenu');
  });

  it("clears the queue with the target on Escape, on the target frame's ✕, and on a right press on the ground, and keeps it on a right press on another body", () => {
    const p = playing();
    const pointer = onCanvas(p);
    p.deliver(entityFrame({ id: 'monster:1', kind: 'monster', x: 12, z: 10 }));
    p.deliver(entityFrame({ id: 'monster:2', kind: 'monster', x: 12, z: 12 }));
    const escape = (): boolean => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    const clearTarget = (): void =>
      container.querySelector('.hud-unit--target')!.querySelector<HTMLButtonElement>('button[aria-label="Clear target"]')!.click();
    const rightPress = (at: { x: number; y: number }): boolean =>
      p.canvas.dispatchEvent(pointer('pointerdown', at, { button: 2, buttons: 2, pointerType: 'mouse' }));
    const lineUp = (): void => {
      p.shell.session.selectEntity('monster:1');
      p.shell.session.queueEntity('monster:2');
      expect(p.shell.session.queue).toEqual(['monster:2']);
    };

    for (const clear of [escape, clearTarget, () => rightPress({ x: 170, y: 60 })]) {
      lineUp();
      clear();
      expect([p.shell.session.target, p.shell.session.queue, p.shell.controller.presentedOverlay]).toEqual([undefined, [], undefined]);
    }

    lineUp();
    rightPress(p.shell.pagePointOf('bren')!);
    expect([p.shell.session.target, p.shell.session.queue]).toEqual(['bren', ['monster:2']]);
  });

  it('closes a window on Escape before it stops a walk under way', () => {
    const p = playing();
    const escape = (): boolean => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    container.querySelector<HTMLButtonElement>('button[aria-label="Players"]')!.click();
    p.shell.session.pressGround({ x: 10, z: 4 }, 0);
    p.shell.session.release({ x: 10, z: 4 });
    expect(p.shell.session.predictor.walk).toMatchObject({ kind: 'path' });

    escape();
    expect([p.shell.session.predictor.walk?.kind, p.shell.hud.isWindowOpen('players')]).toEqual(['path', false]);
    escape();
    expect(p.shell.session.predictor.walk).toBeUndefined();
  });

  it('clears the target on Escape while a press held on the ground steers, and leaves the steer be', () => {
    const p = playing();
    const escape = (): boolean => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    p.shell.session.selectEntity('bren');
    p.shell.session.pressGround({ x: 10, z: 4 }, 0);
    for (let ms = 0; ms <= HOLD_TO_STEER_MS + 100; ms += 50) p.shell.session.runTick(ms);
    expect(p.shell.session.predictor.walk).toMatchObject({ kind: 'steer' });

    escape();
    expect([p.shell.session.predictor.walk?.kind, p.shell.session.target]).toEqual(['steer', undefined]);
  });

  it('stops the walk on Escape while a finger rests on the ground unresolved, since that press has changed nothing yet', () => {
    const p = playing();
    const escape = (): boolean => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    p.shell.session.selectEntity('bren');
    p.shell.session.pressGround({ x: 10, z: 4 }, 0);
    p.shell.session.release({ x: 10, z: 4 });
    p.shell.session.holdGround({ x: 12, z: 10 }, 0);
    expect([p.shell.session.predictor.walk?.kind, p.shell.session.groundPressHeld]).toEqual(['path', false]);

    escape();
    expect([p.shell.session.predictor.walk, p.shell.session.target]).toEqual([undefined, 'bren']);
  });

  it('takes one step on a held Escape, however long it repeats, and keeps every repeat from the browser', () => {
    const p = playing();
    const escape = (repeat: boolean): boolean => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', repeat, cancelable: true }));
    p.shell.session.selectEntity('bren');

    expect(escape(false)).toBe(false);
    expect(p.shell.session.target).toBeUndefined();
    for (let held = 0; held < 30; held += 1) {
      expect(escape(true)).toBe(false);
      expect(p.shell.controller.presentedOverlay).toBeUndefined();
    }
  });

  it('stops the walk on Escape while a finger rests on a body, unlike a press held on the ground, then clears the target, then opens the menu', () => {
    const p = playing();
    const escape = (): boolean => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    p.deliver(entityFrame({ id: 'wren', name: 'Wren', x: 16, z: 10 }));
    p.shell.session.pressEntity('wren');
    p.shell.session.holdEntity('wren', 0);
    expect([p.shell.session.predictor.walk?.kind, p.shell.session.target]).toEqual(['path', 'wren']);

    escape();
    expect([p.shell.session.predictor.walk, p.shell.session.target]).toEqual([undefined, 'wren']);
    escape();
    expect([p.shell.session.target, p.shell.controller.presentedOverlay]).toEqual([undefined, undefined]);
    escape();
    expect(p.shell.controller.presentedOverlay?.kind).toBe('gameMenu');
  });

  it('closes an open chat on Escape before it stops a walk, though its field has lost the keyboard', () => {
    const p = playing();
    const escape = (): boolean => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }));
    (document.activeElement as HTMLElement).blur();
    p.shell.session.pressGround({ x: 10, z: 4 }, 0);
    p.shell.session.release({ x: 10, z: 4 });
    expect([p.shell.hud.chatOpen, p.shell.controller.isChatInputFocused, p.shell.session.predictor.walk?.kind]).toEqual([true, false, 'path']);

    escape();
    expect([p.shell.hud.chatOpen, p.shell.session.predictor.walk?.kind]).toEqual([false, 'path']);
    escape();
    expect(p.shell.session.predictor.walk).toBeUndefined();
  });

  it("closes a carrier's panel on Escape after the windows and before the target", () => {
    const p = playing();
    const escape = (): boolean => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    p.shell.session.pressEntity(PUGNAX);
    // The walk runs out first, since Escape would stop a walk under way before clearing the target.
    for (let time = 0; time <= 4000 && p.shell.session.predictor.walk !== undefined; time += 50) p.shell.session.runTick(time);
    container.querySelector<HTMLButtonElement>('button[aria-label="Players"]')!.click();
    const state = () => [p.shell.hud.isWindowOpen('players'), p.shell.session.servicePanel?.id, p.shell.session.target];
    expect(state()).toEqual([true, PUGNAX, PUGNAX]);

    escape();
    expect(state()).toEqual([false, PUGNAX, PUGNAX]);
    escape();
    expect(state()).toEqual([false, undefined, PUGNAX]);
    expect(container.querySelector('.service-panel')!.classList.contains('hidden')).toBe(true);
    escape();
    expect(state()).toEqual([false, undefined, undefined]);
  });

  it("goes from a quest's page to its list on Escape and then closes the panel, and closes a lone quest's at once, as taking it does", () => {
    const p = playing();
    const escape = (): boolean => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    const POMARIA = 'npc:Orchards/pomaria';
    const log = (done: QuestId[], active: QuestId[] = []): SomnioMessage => ({
      tag: 'quests',
      payload: { active: active.map((questId) => ({ questId, progress: questOf(questId).objectives.map(() => 0) })), done, bounties: [] },
    });
    const state = () => [p.shell.session.servicePanel?.id, container.querySelector('.service-panel:not(.hidden) .quest-page__title')?.textContent];
    p.deliver(entityFrame({ id: POMARIA, kind: 'npc', name: 'Pomaria', x: 9, z: 9 }));
    p.deliver(log(['a-word-to-the-orchards']));
    p.shell.session.pressEntity(POMARIA);
    for (let time = 0; time <= 4000 && p.shell.session.predictor.walk !== undefined; time += 50) p.shell.session.runTick(time);
    container.querySelector<HTMLButtonElement>('.quest-line')!.click();
    expect(state()).toEqual([POMARIA, 'Crows in the Rows']);
    escape();
    expect(state()).toEqual([POMARIA, undefined]);
    escape();
    expect(state()).toEqual([undefined, undefined]);

    const others: QuestId[] = ['a-word-to-the-orchards', 'the-swollen-comb'];
    p.deliver(log(others));
    p.shell.session.pressEntity(POMARIA);
    expect(state()).toEqual([POMARIA, 'Crows in the Rows']);
    escape();
    expect(state()).toEqual([undefined, undefined]);
    p.shell.session.pressEntity(POMARIA);
    p.deliver(log(others, ['crows-in-the-rows']));
    expect([...state(), container.querySelector('.service-panel')!.classList.contains('hidden')]).toEqual([undefined, undefined, true]);
  });

  it('closes the chat, then the newest window, then clears the target, and only then opens the menu on Escape', () => {
    const p = playing();
    const escape = (): boolean => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    const label = (name: string) => container.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`)!;
    p.shell.session.selectEntity('bren');
    label('Players').click();
    label('Character').click();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }));
    const state = () => [
      p.shell.hud.chatOpen,
      p.shell.hud.isWindowOpen('players'),
      p.shell.hud.isWindowOpen('character'),
      p.shell.session.target,
      p.shell.controller.presentedOverlay?.kind,
    ];
    expect(state()).toEqual([true, true, true, 'bren', undefined]);
    expect(p.shell.controller.isChatInputFocused).toBe(true);

    escape();
    expect(state()).toEqual([false, true, true, 'bren', undefined]);
    expect(p.shell.controller.isChatInputFocused).toBe(false);
    escape();
    expect(state()).toEqual([false, true, false, 'bren', undefined]);
    escape();
    expect(state()).toEqual([false, false, false, 'bren', undefined]);
    escape();
    expect(state()).toEqual([false, false, false, undefined, undefined]);
    escape();
    expect(state()).toEqual([false, false, false, undefined, 'gameMenu']);
  });

  it('opens and closes the Character window on C and on I while the world has the keyboard, and not while the chat has it or with a modifier', () => {
    const p = playing();
    const press = (key: string, init: KeyboardEventInit = {}): boolean =>
      window.dispatchEvent(new KeyboardEvent('keydown', { key, cancelable: true, ...init }));
    press('c');
    expect(p.shell.hud.isWindowOpen('character')).toBe(true);
    press('I');
    expect(p.shell.hud.isWindowOpen('character')).toBe(false);
    press('i', { metaKey: true });
    press('c', { ctrlKey: true });
    expect(p.shell.hud.isWindowOpen('character')).toBe(false);

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }));
    expect(p.shell.controller.isChatInputFocused).toBe(true);
    press('c');
    expect(p.shell.hud.isWindowOpen('character')).toBe(false);
  });

  it('opens and closes the Players window on O while the world has the keyboard, and not while the chat has it or with a modifier', () => {
    const p = playing();
    const press = (key: string, init: KeyboardEventInit = {}): boolean =>
      window.dispatchEvent(new KeyboardEvent('keydown', { key, cancelable: true, ...init }));
    press('o');
    expect([p.shell.hud.isWindowOpen('players'), p.shell.hud.isWindowOpen('character')]).toEqual([true, false]);
    press('O');
    expect(p.shell.hud.isWindowOpen('players')).toBe(false);
    press('o', { metaKey: true });
    press('o', { ctrlKey: true });
    press('o', { altKey: true });
    expect(p.shell.hud.isWindowOpen('players')).toBe(false);

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }));
    expect(p.shell.controller.isChatInputFocused).toBe(true);
    press('o');
    expect(p.shell.hud.isWindowOpen('players')).toBe(false);
  });

  it('opens the chat on Enter while the world has the keyboard, and not while a control or an overlay has it', () => {
    const p = playing();
    const enter = (target: EventTarget = window): boolean =>
      target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    const walk = container.querySelector<HTMLButtonElement>('button[aria-label="Walk"]')!;

    enter(walk);
    expect(p.shell.hud.chatOpen).toBe(false);
    p.shell.controller.presentedOverlay = { kind: 'gameMenu' };
    enter();
    expect(p.shell.hud.chatOpen).toBe(false);
    p.shell.controller.presentedOverlay = undefined;
    enter();
    expect(p.shell.hud.chatOpen).toBe(true);
    expect(document.activeElement).toBe(p.shell.hud.chatInput);

    // R types into the open field rather than toggling Walk.
    p.shell.hud.chatInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', code: 'KeyR', bubbles: true, cancelable: true }));
    expect(p.shell.session.walking).toBe(false);
    p.shell.hud.chatInput.value = 'hallo';
    p.shell.hud.chatInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(p.sent()).toContainEqual({ tag: 'clientSay', payload: { text: 'hallo', kind: 'say' } });
    expect([p.shell.hud.chatOpen, p.shell.controller.isChatInputFocused]).toEqual([false, false]);
  });

  it('asks for fullscreen on Alt+Enter, under an overlay too, without opening the chat, and not from the chat field', () => {
    // happy-dom has no Fullscreen API: nothing is fullscreen, so each toggle asks to enter it.
    const requestFullscreen = vi.fn(() => Promise.resolve());
    container.requestFullscreen = requestFullscreen;
    const p = playing();
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => null });
    onTestFinished(() => {
      delete (document as { fullscreenElement?: unknown }).fullscreenElement;
    });
    const altEnter = (): boolean => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', altKey: true, cancelable: true }));

    expect(altEnter()).toBe(false);
    expect([requestFullscreen.mock.calls.length, p.shell.hud.chatOpen]).toEqual([1, false]);
    p.shell.controller.presentedOverlay = { kind: 'options' };
    altEnter();
    expect(requestFullscreen).toHaveBeenCalledTimes(2);
    p.shell.controller.presentedOverlay = undefined;
    p.shell.hud.openChat();
    p.shell.hud.chatInput.value = 'hallo';
    p.shell.hud.chatInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', altKey: true, bubbles: true, cancelable: true }));
    expect([requestFullscreen.mock.calls.length, p.shell.controller.isChatInputFocused, p.sent()]).toEqual([
      2,
      true,
      expect.not.arrayContaining([expect.objectContaining({ tag: 'clientSay' })]),
    ]);
  });

  it('locks Escape while the game holds fullscreen, by whichever way the browser offers, and lets it go once out of it', () => {
    let fullscreen: Element | null = null;
    const requestFullscreen = vi.fn(() => Promise.resolve());
    container.requestFullscreen = requestFullscreen;
    playing();
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => fullscreen });
    const keyboard = { lock: vi.fn(() => Promise.reject(new Error('refused'))), unlock: vi.fn() };
    Object.defineProperty(navigator, 'keyboard', { configurable: true, value: keyboard });
    onTestFinished(() => {
      delete (document as { fullscreenElement?: unknown }).fullscreenElement;
      delete (navigator as { keyboard?: unknown }).keyboard;
    });

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', altKey: true, cancelable: true }));
    expect(requestFullscreen).toHaveBeenCalledWith({ keyboardLock: 'browser' });
    fullscreen = container;
    document.dispatchEvent(new Event('fullscreenchange'));
    expect(keyboard.lock.mock.calls).toEqual([[['Escape']]]);

    const unlocked = keyboard.unlock.mock.calls.length;
    fullscreen = null;
    document.dispatchEvent(new Event('fullscreenchange'));
    expect([keyboard.lock.mock.calls.length, keyboard.unlock.mock.calls.length > unlocked]).toEqual([1, true]);
  });

  describe('the small map', () => {
    const mapShown = (p: ReturnType<typeof playing>): boolean => !p.shell.hud.root.querySelector('.hud-map')!.classList.contains('hidden');

    it('goes and comes with its switch in Options, which a page loaded later finds as it was left', () => {
      const p = playing();
      const flip = (shell: AppShell): void => {
        shell.controller.presentedOverlay = { kind: 'options' };
        const label = [...shell.overlays.presentedCard!.querySelectorAll('label')].find((node) => node.textContent === 'Small map')!;
        document.getElementById(label.htmlFor)!.click();
      };
      expect(mapShown(p)).toBe(true);
      flip(p.shell);
      expect(mapShown(p)).toBe(false);
      p.shell.dispose();
      container.replaceChildren();

      const later = playing();
      expect(mapShown(later)).toBe(false);
      flip(later.shell);
      expect(mapShown(later)).toBe(true);
      later.shell.dispose();
      container.replaceChildren();
      expect(mapShown(playing())).toBe(true);
    });

    it('is shown for a choice stored as junk or in a storage that throws, and a choice that cannot be kept throws nothing', () => {
      const reads = ['not json', 'null', '7', '{}', '{"smallMap":"no"}', '{"smallMap":false}'].map(
        (kept) => readDisplaySettings({ getItem: () => kept }).smallMap,
      );
      expect(reads).toEqual([true, true, true, true, true, false]);
      const blocked = vi.fn(() => {
        throw new Error('blocked');
      });
      expect(readDisplaySettings({ getItem: blocked })).toEqual({ smallMap: true });
      expect(() => writeDisplaySettings({ smallMap: false }, { setItem: blocked })).not.toThrow();
      expect(blocked).toHaveBeenCalledTimes(2);
    });

    it('says what lies under a mouse that rests on it over frames without a move', () => {
      let clock = 1000;
      vi.spyOn(performance, 'now').mockImplementation(() => clock);
      const p = playing();
      const { frame, under } = resting(p);
      const map = p.shell.hud.root.querySelector<HTMLElement>('.hud-map')!;
      vi.spyOn(map, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 184, 184));
      under.mockReturnValue(map);
      clock += 40;
      frame();
      map.dispatchEvent(new PointerEvent('pointermove', { clientX: 92, clientY: 92, pointerType: 'mouse', bubbles: true }));
      const tip = p.shell.hud.root.querySelector('[role="tooltip"]')!;
      const said = (): string | undefined => (tip.classList.contains('hidden') ? undefined : (tip.querySelector('.hud-tip__title')?.textContent ?? undefined));
      // Pugnax stands a meter from the player, who is in the middle of the map.
      const titles = [0, 1, 2].map(() => {
        clock += 40;
        frame();
        return said();
      });
      map.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse' }));
      frame();
      expect([titles, said()]).toEqual([['Pugnax', 'Pugnax', 'Pugnax'], undefined]);
    });
  });

  describe('the sound settings', () => {
    const pressShiftM = (target: EventTarget, init: KeyboardEventInit = {}): boolean =>
      target.dispatchEvent(new KeyboardEvent('keydown', { key: 'M', code: 'KeyM', shiftKey: true, bubbles: true, cancelable: true, ...init }));

    /** Options presented, and its Mute and its sliders by their labels. */
    function openOptions(p: ReturnType<typeof playing>) {
      p.shell.controller.presentedOverlay = { kind: 'options' };
      const card = p.shell.overlays.presentedCard!;
      const control = (name: string): HTMLInputElement => {
        const label = [...card.querySelectorAll('label')].find((node) => node.textContent === name);
        if (label === undefined) throw new Error(`no control "${name}"`);
        return document.getElementById(label.htmlFor) as HTMLInputElement;
      };
      return { card, control, mute: control('Mute') };
    }

    beforeEach(() => writeSoundSettings({ ...DEFAULT_SOUND_SETTINGS }));

    it('lists the sound settings above Fullscreen, and keeps its elements across a repaint and a Shift+M press', () => {
      container.requestFullscreen = () => Promise.resolve();
      const p = playing();
      const options = openOptions(p);
      expect([...options.card.querySelectorAll('h2, label, p, button')].map((node) => node.textContent)).toEqual([
        'Sound',
        'Master',
        'Music',
        'Ambience',
        'Effects',
        'Mute',
        'Display',
        'Small map',
        'FullscreenAltEnter',
        'Close',
      ]);
      const before = [...options.card.querySelectorAll('*')];
      p.shell.render();
      p.shell.render();
      options.mute.focus();
      pressShiftM(options.mute);
      expect(options.mute.checked).toBe(true);
      expectSameElements([...options.card.querySelectorAll('*')], before);
    });

    it('leaves Fullscreen out where the page has none, and Alt+Enter then does nothing', () => {
      const p = playing();
      const { card } = openOptions(p);
      expect([...card.querySelectorAll('button')].map((node) => node.textContent)).toEqual(['Close']);
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', altKey: true, cancelable: true }));
      expect(p.shell.controller.presentedOverlay).toEqual({ kind: 'options' });
    });

    it('mutes and unmutes on Shift+M under the Options overlay, whose Mute follows, and not in the chat, under the game menu, on a repeat, with another modifier, or without Shift', () => {
      const p = playing();
      p.shell.hud.openChat();
      pressShiftM(p.shell.hud.chatInput);
      p.shell.hud.closeChat();
      p.shell.controller.presentedOverlay = { kind: 'gameMenu' };
      pressShiftM(document.body);
      const { mute } = openOptions(p);
      expect(mute.checked).toBe(false);

      mute.focus();
      expect(pressShiftM(mute)).toBe(false);
      expect(mute.checked).toBe(true);
      pressShiftM(mute, { repeat: true });
      for (const modifier of ['altKey', 'ctrlKey', 'metaKey']) pressShiftM(mute, { [modifier]: true });
      pressShiftM(mute, { key: 'm', shiftKey: false });
      expect([mute.checked, p.shell.hud.isWindowOpen('map')]).toEqual([true, false]);
      pressShiftM(mute);
      expect(mute.checked).toBe(false);
    });

    it('mutes nothing on Shift+M behind the card asking an upright phone to turn, with Options open behind it too, and mutes once it goes', () => {
      const p = playing();
      const { mute } = openOptions(p);
      Object.defineProperty(window.navigator, 'maxTouchPoints', { value: 1, configurable: true });
      const { innerWidth, innerHeight } = window;
      layOut(390, 844);
      try {
        expect(p.shell.notices.standing).toBe(true);
        pressShiftM(document.body);
        expect(mute.checked).toBe(false);
      } finally {
        Object.defineProperty(window.navigator, 'maxTouchPoints', { value: 0, configurable: true });
        layOut(innerWidth, innerHeight);
      }
      expect(p.shell.notices.standing).toBe(false);
      pressShiftM(document.body);
      expect(mute.checked).toBe(true);
    });

    it('shows Mute checked when Options opens again after Shift+M in the world', () => {
      const p = playing();
      expect(openOptions(p).mute.checked).toBe(false);
      p.shell.controller.presentedOverlay = undefined;

      pressShiftM(document.body);

      expect(openOptions(p).mute.checked).toBe(true);
    });

    it('opens Options at the saved settings, and keeps each move of a slider and of Mute at once', () => {
      writeSoundSettings({ ...DEFAULT_SOUND_SETTINGS, music: 0.25 });
      const p = playing();
      const { control, mute } = openOptions(p);
      expect(control('Music').value).toBe('25');

      control('Music').value = '40';
      control('Music').dispatchEvent(new Event('input'));
      expect(readSoundSettings()).toEqual({ ...DEFAULT_SOUND_SETTINGS, music: 0.4 });
      mute.click();
      expect(readSoundSettings()).toEqual({ ...DEFAULT_SOUND_SETTINGS, music: 0.4, muted: true });
    });
  });

  it('opens the game menu from Settings, and shows the world clock and where the player stands', () => {
    const p = playing();
    const clock = container.querySelector('.hud-clock')!;
    expect(clock.querySelector('.hud-clock__place')?.textContent).toBe('Meadow');
    // `enterSpaceFrame` starts the world at 00:00 on its first day.
    expect(clock.querySelector('.hud-clock__time')?.textContent).toBe('00:00');
    container.querySelector<HTMLButtonElement>('button[aria-label="Settings"]')!.click();
    expect(p.shell.controller.presentedOverlay?.kind).toBe('gameMenu');
  });

  describe('the movement keys', () => {
    const mouse = { pointerType: 'mouse' };
    let clock: number;

    beforeEach(() => {
      clock = 1000;
      vi.spyOn(performance, 'now').mockImplementation(() => clock);
    });

    /** A frame drawn 0.1 s after the last, as the browser's frames come. */
    const frame = (p: ReturnType<typeof playing>): void => {
      clock += 100;
      (p.shell as unknown as { onFrame(timestamp: number): void }).onFrame(clock);
    };
    const press = (key: string, init: KeyboardEventInit = {}): boolean =>
      window.dispatchEvent(new KeyboardEvent('keydown', { key, code: `Key${key.toUpperCase()}`, cancelable: true, ...init }));
    const self = (p: ReturnType<typeof playing>): { x: number; z: number } => ({ ...p.shell.controller.entities.get('self')!.position });
    const pickUps = (p: ReturnType<typeof playing>): string[] => p.sent().flatMap((message) => (message.tag === 'pickUp' ? [message.payload.lootId] : []));
    const follows = (p: ReturnType<typeof playing>): SomnioMessage[] => p.sent().filter((message) => message.tag === 'follow');
    /** The ground under a page point of the canvas `onCanvas` lays out. */
    const groundUnder = (p: ReturnType<typeof playing>, at: { x: number; y: number }): { x: number; z: number } =>
      p.shell.scene!.groundPointAt(at.x / 100 - 1, 1 - at.y / 50)!;
    const heading = (from: { x: number; z: number }, to: { x: number; z: number }): number => headingFromVector(to.x - from.x, to.z - from.z);

    it('gathers one drop of their own a press of G while the world has the keyboard, and none with a modifier, held, or the chat open', () => {
      const p = playing();
      for (const [lootId, x] of [
        ['near', 9.5],
        ['next', 9],
      ] as const)
        p.deliver({ tag: 'loot', payload: { lootId, x, z: 10.5, contents: { kind: 'trophy', monsterKind: 'ghost' } } });
      press('g', { ctrlKey: true });
      press('g', { repeat: true });
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }));
      press('g');
      frame(p);
      expect(pickUps(p)).toEqual([]);

      p.shell.hud.closeChat();
      press('g');
      press('g', { repeat: true });
      for (let frames = 0; frames < 20; frames += 1) frame(p);
      expect(pickUps(p)).toEqual(['near']);
    });

    it('empties the pickup queue as an overlay opens, so nothing is walked to once it closes', () => {
      const p = playing();
      p.deliver({ tag: 'loot', payload: { lootId: 'far', x: 5, z: 13, contents: { kind: 'trophy', monsterKind: 'ghost' } } });
      press('g');
      frame(p);
      frame(p);
      p.shell.controller.presentedOverlay = { kind: 'gameMenu' };
      p.shell.controller.presentedOverlay = undefined;
      const at = self(p);
      for (let frames = 0; frames < 40; frames += 1) frame(p);
      expect([self(p), pickUps(p)]).toEqual([at, []]);
    });

    it('walks on toward the ground under the cursor on T, aimed again by T and never by the mouse alone, and not with a modifier, held, or the chat open', () => {
      const p = playing();
      const pointer = onCanvas(p);
      const first = { x: 30, y: 80 };
      p.canvas.dispatchEvent(pointer('pointermove', first, mouse));
      press('t', { altKey: true });
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }));
      press('t');
      expect(p.shell.session.predictor.walk).toBeUndefined();
      p.shell.hud.closeChat();

      press('t');
      const aimed = heading({ x: 10, z: 10 }, groundUnder(p, first));
      expect(p.shell.session.predictor.walk).toEqual({ kind: 'autorun', heading: expect.closeTo(aimed, 6) });
      const second = { x: 170, y: 20 };
      p.canvas.dispatchEvent(pointer('pointermove', second, mouse));
      press('t', { repeat: true });
      frame(p);
      frame(p);
      expect(p.shell.session.predictor.walk).toEqual({ kind: 'autorun', heading: expect.closeTo(aimed, 6) });

      press('t');
      expect(p.shell.session.predictor.walk).toEqual({ kind: 'autorun', heading: expect.closeTo(heading(self(p), groundUnder(p, second)), 6) });
    });

    it.each<[string, (p: ReturnType<typeof playing>) => void]>([
      [
        'an overlay opened and closed between frames',
        (p) => {
          p.shell.controller.presentedOverlay = { kind: 'gameMenu' };
          p.shell.controller.presentedOverlay = undefined;
        },
      ],
      [
        'the tab hidden and shown again',
        () => {
          tabTo('hidden');
          tabTo('visible');
        },
      ],
    ])('ends autorun on %s, a locked stick included', (_label, interrupt) => {
      const p = playing();
      p.shell.session.pushStick(0, 'run');
      p.shell.session.liftStick(true);
      frame(p);
      expect(p.shell.session.predictor.walk?.kind).toBe('autorun');
      interrupt(p);
      frame(p);
      expect(p.shell.session.predictor.walk).toBeUndefined();

      press('t');
      frame(p);
      frame(p);
      expect(p.shell.session.predictor.walk?.kind).toBe('autorun');
      interrupt(p);
      const at = self(p);
      for (let frames = 0; frames < 5; frames += 1) frame(p);
      expect(self(p)).toEqual(at);
      expect(p.shell.session.predictor.walk).toBeUndefined();
    });

    /** A player following Bren, who stands a step east of them, standing behind him. */
    function following() {
      const p = playing();
      p.shell.session.selectEntity('bren');
      p.shell.session.takeMovement('follow');
      p.shell.session.startFollow();
      for (let frames = 0; frames < 40; frames += 1) frame(p);
      expect(p.shell.session.predictor.walk).toBeUndefined();
      return p;
    }

    describe.each(['held', 'locked'] as const)('with the stick %s', (state) => {
      /** A Fighter walking south by the stick, a nightmare out of reach to the west, on a phone's layout. */
      function onStick() {
        Object.defineProperty(window.navigator, 'maxTouchPoints', { value: 1, configurable: true });
        onTestFinished(() => {
          Object.defineProperty(window.navigator, 'maxTouchPoints', { value: 0, configurable: true });
        });
        const p = playing();
        p.deliver(progressionFrame('fighter', { brace: 1 }));
        p.deliver(entityFrame({ id: 'monster:1', kind: 'monster', x: 4, z: 14 }));
        p.shell.session.pushStick(0, 'run');
        frame(p);
        if (state === 'locked') p.shell.session.liftStick(true);
        frame(p);
        return p;
      }
      /** Whether the player goes on due south over the next frame. */
      const walksOn = (p: ReturnType<typeof playing>): boolean => {
        const from = self(p);
        frame(p);
        return self(p).z > from.z + 0.2 && Math.abs(self(p).x - from.x) < 1e-6;
      };
      const pressKey = (key: string, code: string): boolean => window.dispatchEvent(new KeyboardEvent('keydown', { key, code, cancelable: true }));

      it('switches slot 1 on and uses an ability, by their keys and their buttons, and walks on', () => {
        const p = onStick();
        p.shell.session.selectEntity('monster:1');
        pressKey('1', 'Digit1');
        expect([p.shell.session.engaged, walksOn(p)]).toEqual([true, true]);
        container.querySelector<HTMLButtonElement>('button[aria-label^="Attack"]')!.click();
        expect([p.shell.session.engaged, walksOn(p)]).toEqual([false, true]);
        pressKey('2', 'Digit2');
        expect([p.tags().filter((tag) => tag === 'useAbility').length, walksOn(p)]).toEqual([1, true]);
      });

      it("picks up from a finger's orb: what lies in reach and walks on while held, and by a walk of its own while locked", () => {
        const p = onStick();
        const { x, z } = self(p);
        p.deliver({ tag: 'loot', payload: { lootId: 'near', x: x - 0.5, z: z + 0.5, contents: { kind: 'trophy', monsterKind: 'ghost' } } });
        container.querySelector<HTMLButtonElement>('button[aria-label="Pick up"]')!.click();
        expect(pickUps(p)).toEqual(state === 'held' ? ['near'] : []);
        expect(walksOn(p)).toBe(state === 'held');
        expect(pickUps(p)).toEqual(['near']);
      });

      it.each<[string, (p: ReturnType<typeof playing>) => void]>([
        ['T', () => press('t')],
        ['X', () => press('x')],
        [
          "a mouse's press on the ground",
          (p) => {
            vi.spyOn(p.shell.scene!, 'pressTargetAt').mockReturnValueOnce({ kind: 'ground', point: { x: 4, z: 10 } });
            p.canvas.dispatchEvent(onCanvas(p)('pointerdown', { x: 30, y: 20 }, { ...mouse, pointerId: 1, isPrimary: true }));
            window.dispatchEvent(onCanvas(p)('pointerup', { x: 30, y: 20 }, { ...mouse, pointerId: 1, isPrimary: true }));
          },
        ],
      ])('%s takes the walk over only while it is locked', (label, input) => {
        const p = onStick();
        p.shell.controller.entities.get('self')!.facing = 90;
        // T with no cursor aims ahead of the facing, which here is not the way the stick points.
        if (label === 'T') vi.spyOn(p.shell as unknown as { cursorGround: unknown }, 'cursorGround', 'get').mockReturnValue(undefined);
        input(p);
        expect(walksOn(p)).toBe(state === 'held');
        expect(p.tags().includes('emote')).toBe(label === 'X' && state === 'locked');
      });

      it('stops on Escape while locked, and else clears the target and walks on', () => {
        const p = onStick();
        p.shell.session.selectEntity('monster:1');
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
        expect([p.shell.session.target, walksOn(p)]).toEqual(state === 'held' ? [undefined, true] : ['monster:1', false]);
      });
    });

    describe("a thumb on a finger's stick", () => {
      const MIDDLE = 88;
      /** A phone's layout with the player on open ground, and the stick's square at the page's left top corner. */
      function withStick() {
        Object.defineProperty(window.navigator, 'maxTouchPoints', { value: 1, configurable: true });
        onTestFinished(() => {
          Object.defineProperty(window.navigator, 'maxTouchPoints', { value: 0, configurable: true });
        });
        const p = playing();
        // The first frame takes no time.
        frame(p);
        const stick = container.querySelector<HTMLElement>('.hud-stick')!;
        const thumb = (type: string, x: number, y: number): void => {
          stick.dispatchEvent(
            new PointerEvent(type, { bubbles: true, pointerId: 7, pointerType: 'touch', button: 0, clientX: MIDDLE + x, clientY: MIDDLE + y }),
          );
        };
        const walks = (): boolean => {
          const from = self(p);
          frame(p);
          return Math.hypot(self(p).x - from.x, self(p).z - from.z) > 0.05;
        };
        return { p, stick, thumb, walks };
      }

      it('walks the player where it points on the screen until it lifts, or on from past the ring until it lands again', () => {
        const { p, stick, thumb, walks } = withStick();
        thumb('pointerdown', 0, 0);
        expect(walks()).toBe(false);
        thumb('pointermove', 0, -40);
        const from = self(p);
        expect(walks()).toBe(true);
        const { dx, dz } = worldMovement(0, -1);
        const went = { x: self(p).x - from.x, z: self(p).z - from.z };
        expect(Math.atan2(went.x, went.z)).toBeCloseTo(Math.atan2(dx, dz), 6);
        thumb('pointerup', 0, -40);
        expect(walks()).toBe(false);

        thumb('pointerdown', 0, 0);
        thumb('pointermove', 0, -100);
        thumb('pointerup', 0, -100);
        expect([walks(), stick.classList.contains('hud-stick--locked')]).toEqual([true, true]);
        thumb('pointerdown', 0, 0);
        expect(walks()).toBe(false);
      });

      it('shows that the walk it left under way ended', () => {
        const { p, stick, thumb } = withStick();
        thumb('pointerdown', 0, 0);
        thumb('pointermove', 100, 0);
        thumb('pointerup', 100, 0);
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
        frame(p);
        expect(stick.classList.contains('hud-stick--locked')).toBe(false);
      });

      it.each<[string, (p: ReturnType<typeof playing>) => void]>([
        [
          'an overlay',
          (p) => {
            p.shell.controller.presentedOverlay = { kind: 'gameMenu' };
            p.shell.controller.presentedOverlay = undefined;
          },
        ],
        [
          'a hidden tab',
          () => {
            tabTo('hidden');
            tabTo('visible');
          },
        ],
        [
          'the big map',
          (p) => {
            p.shell.hud.openWindow('map');
            p.shell.hud.closeWindow('map');
          },
        ],
        [
          'Talents',
          (p) => {
            p.shell.hud.openWindow('talents');
            p.shell.hud.closeWindow('talents');
          },
        ],
        [
          'the card that asks to turn an upright phone',
          () => {
            const { innerWidth, innerHeight } = window;
            layOut(390, 844);
            layOut(innerWidth, innerHeight);
          },
        ],
      ])('is let go of for %s, and walks no one until it lands again, nor on by itself', (_label, interrupt) => {
        const { p, thumb, walks } = withStick();
        thumb('pointerdown', 0, 0);
        thumb('pointermove', -40, 0);
        expect(walks()).toBe(true);
        interrupt(p);
        thumb('pointermove', 0, 40);
        expect(walks()).toBe(false);
        thumb('pointerup', 0, 40);
        thumb('pointerdown', 0, 0);
        thumb('pointermove', 0, 100);
        thumb('pointerup', 0, 100);
        expect(walks()).toBe(true);
        interrupt(p);
        expect(walks()).toBe(false);
      });

      it('is let go of as the keyboard comes up under the chat and hides the stick, while a walk it left under way goes on', () => {
        const viewport = Object.assign(new EventTarget(), { height: 343, offsetTop: 0, scale: 1 });
        vi.stubGlobal('visualViewport', viewport);
        onTestFinished(() => void vi.unstubAllGlobals());
        container.getBoundingClientRect = () => new DOMRect(0, 0, 734, 343);
        const keyboard = (height: number): void => {
          viewport.height = 343 - height;
          viewport.dispatchEvent(new Event('resize'));
        };
        const { p, thumb, walks } = withStick();
        const typing = (): boolean => p.shell.hud.root.classList.contains('hud--typing');
        thumb('pointerdown', 0, 0);
        thumb('pointermove', -40, 0);
        p.shell.hud.openChat();
        expect([typing(), walks()]).toEqual([false, true]);
        keyboard(186);
        thumb('pointermove', 0, 40);
        expect([typing(), walks()]).toEqual([true, false]);
        keyboard(0);
        thumb('pointerup', 0, 40);
        expect([typing(), walks()]).toEqual([false, false]);

        thumb('pointerdown', 0, 0);
        thumb('pointermove', 0, 100);
        thumb('pointerup', 0, 100);
        keyboard(186);
        expect([typing(), walks()]).toEqual([true, true]);
      });

      it('is let go of as the window loses the focus, while a walk it left under way goes on', () => {
        const { p, stick, thumb, walks } = withStick();
        /** The window loses the focus, after which the first frame takes no time. */
        const blur = (): void => {
          window.dispatchEvent(new Event('blur'));
          frame(p);
        };
        thumb('pointerdown', 0, 0);
        thumb('pointermove', -40, 0);
        expect(walks()).toBe(true);
        blur();
        thumb('pointermove', 0, 40);
        expect([walks(), stick.classList.contains('hud-stick--held')]).toEqual([false, false]);
        thumb('pointerup', 0, 40);

        thumb('pointerdown', 0, 0);
        thumb('pointermove', 0, 100);
        thumb('pointerup', 0, 100);
        blur();
        expect([walks(), stick.classList.contains('hud-stick--locked')]).toEqual([true, true]);
      });

      it.each(['held', 'locked'])('walks on beside an open window, %s', (state) => {
        const { p, thumb, walks } = withStick();
        thumb('pointerdown', 0, 0);
        thumb('pointermove', -100, 0);
        if (state === 'locked') thumb('pointerup', -100, 0);
        p.shell.hud.openWindow('quests');
        expect(walks()).toBe(true);
      });
    });

    it('stops a standing follower on Escape, keeping the target and opening no menu', () => {
      const p = following();
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
      expect(follows(p).at(-1)).toEqual({ tag: 'follow', payload: { on: false } });
      expect([p.shell.session.target, p.shell.controller.presentedOverlay]).toEqual(['bren', undefined]);
    });

    it('keeps following through F and a window key, and stops on the 1 key', () => {
      const p = following();
      press('f');
      press('o');
      expect(follows(p)).toHaveLength(1);
      window.dispatchEvent(new KeyboardEvent('keydown', { key: '1', code: 'Digit1', cancelable: true }));
      expect(follows(p).at(-1)).toEqual({ tag: 'follow', payload: { on: false } });
    });

    describe.each<[string, () => ReturnType<typeof playing>, (p: ReturnType<typeof playing>) => boolean]>([
      ['a follow', () => following(), (p) => follows(p).length === 1],
      [
        'autorun',
        () => {
          const p = playing();
          press('t');
          frame(p);
          return p;
        },
        (p) => p.shell.session.predictor.walk?.kind === 'autorun',
      ],
    ])('from %s', (_label, drive, drivenOn) => {
      it.each<[string, (p: ReturnType<typeof playing>) => void]>([
        [
          "a mouse's press on a nightmare",
          (p) => {
            p.deliver(entityFrame({ id: 'monster:1', kind: 'monster', x: 13, z: 12 }));
            vi.spyOn(p.shell.scene!, 'pressTargetAt').mockReturnValueOnce({ kind: 'entity', entityId: 'monster:1' });
            p.canvas.dispatchEvent(onCanvas(p)('pointerdown', { x: 30, y: 20 }, { ...mouse, pointerId: 1, isPrimary: true }));
          },
        ],
        [
          "a mouse's press on the ground",
          (p) => p.canvas.dispatchEvent(onCanvas(p)('pointerdown', { x: 170, y: 60 }, { ...mouse, pointerId: 1, isPrimary: true })),
        ],
        [
          'the 2 key with an ability taught',
          (p) => {
            p.deliver(progressionFrame('fighter', { brace: 1 }));
            window.dispatchEvent(new KeyboardEvent('keydown', { key: '2', code: 'Digit2', cancelable: true }));
          },
        ],
      ])('ends it on %s', (_input, input) => {
        const p = drive();
        expect(drivenOn(p)).toBe(true);
        input(p);
        expect(drivenOn(p)).toBe(false);
      });
    });

    it('picks up a drop a finger taps as it lifts', () => {
      const p = playing();
      p.deliver({ tag: 'loot', payload: { lootId: 'near', x: 10, z: 10.5, contents: { kind: 'trophy', monsterKind: 'ghost' } } });
      vi.spyOn(p.shell.scene!, 'pressTargetAt').mockReturnValue({ kind: 'loot', lootId: 'near' });
      const pointer = onCanvas(p);
      const touch = { pointerType: 'touch', pointerId: 1, isPrimary: true };
      p.canvas.dispatchEvent(pointer('pointerdown', { x: 170, y: 60 }, touch));
      frame(p);
      expect(pickUps(p)).toEqual([]);
      window.dispatchEvent(pointer('pointerup', { x: 170, y: 60 }, touch));
      for (let frames = 0; frames < 10; frames += 1) frame(p);
      expect(pickUps(p)).toEqual(['near']);
    });

    describe('a pinch of two fingers', () => {
      const CHAIR = { sector: 'Meadow', placementId: 'chair-1', place: 0 };
      const chairMeadow = outdoorSector('Meadow', { x: 0, z: 0 }, { placements: [{ id: 'chair-1', modelId: 'chair', x: 14, z: 10, yaw: 0, elevation: 0 }] });
      const FAR: SomnioMessage = { tag: 'loot', payload: { lootId: 'far', x: 10, z: 13, contents: { kind: 'trophy', monsterKind: 'ghost' } } };
      const gathered = (p: ReturnType<typeof playing>): void => {
        for (let frames = 0; frames < 30; frames += 1) frame(p);
        expect(pickUps(p)).toEqual(['far']);
      };

      /** A pinch whose first finger lands on `target` and rests a frame before the second lands, with a frame between each step. */
      function pinch(p: ReturnType<typeof playing>, target: PressTarget): void {
        vi.spyOn(p.shell.scene!, 'pressTargetAt').mockReturnValueOnce(target);
        const pointer = onCanvas(p);
        const finger = (pointerId: number) => ({ pointerType: 'touch', pointerId, isPrimary: pointerId === 1 });
        p.canvas.dispatchEvent(pointer('pointerdown', { x: 170, y: 60 }, finger(1)));
        frame(p);
        p.canvas.dispatchEvent(pointer('pointerdown', { x: 180, y: 60 }, finger(2)));
        window.dispatchEvent(pointer('pointermove', { x: 182, y: 60 }, { ...finger(2), buttons: 1 }));
        frame(p);
        window.dispatchEvent(pointer('pointerup', { x: 182, y: 60 }, finger(2)));
        window.dispatchEvent(pointer('pointerup', { x: 170, y: 60 }, finger(1)));
        frame(p);
      }

      describe.each<[string, PressTarget]>([
        ['a drop', { kind: 'loot', lootId: 'far' }],
        ['a fixture', { kind: 'fixture', carrierId: 'fixture:Meadow/board' }],
        ['a seat', { kind: 'seat', seat: CHAIR }],
        ['a door', { kind: 'door', sector: 'Meadow', doorId: 'exit' }],
        ['the ground', { kind: 'ground', point: { x: 12, z: 12 } }],
        ['a body', { kind: 'entity', entityId: PUGNAX }],
      ])('whose first finger lands on %s', (_target, target) => {
        it.each<[string, () => ReturnType<typeof playing>, (p: ReturnType<typeof playing>) => void]>([
          [
            'the walk a press made to a drop and its ring, which picks the drop up on arrival',
            () => {
              const p = playing();
              p.deliver(FAR);
              p.shell.session.takeMovement('press');
              p.shell.session.pressLoot('far');
              frame(p);
              return p;
            },
            gathered,
          ],
          [
            'the place to sit asked for, which is pressed again as another dreamer takes it',
            () => {
              const p = playing(chairMeadow);
              p.shell.session.takeMovement('press');
              p.shell.session.pressSeat(CHAIR);
              for (let frames = 0; frames < 60 && !p.tags().includes('takeSeat'); frames += 1) frame(p);
              expect(p.tags()).toContain('takeSeat');
              return p;
            },
            (p) => {
              const refusal = vi.spyOn(p.shell.scene!, 'showRefusal');
              p.deliver({ tag: 'posture', payload: { entityId: 'bren', posture: { pose: 'seated', seat: CHAIR } } });
              expect(refusal).toHaveBeenCalledWith({ kind: 'seatTaken', seat: CHAIR });
            },
          ],
          [
            'a follow',
            following,
            (p) => expect([follows(p), p.shell.session.followsLeader]).toEqual([[{ tag: 'follow', payload: { on: true, leaderId: 'bren' } }], true]),
          ],
          [
            'autorun',
            () => {
              const p = playing();
              press('t');
              frame(p);
              return p;
            },
            (p) => {
              frame(p);
              expect(p.shell.session.predictor.walk?.kind).toBe('autorun');
            },
          ],
          [
            'the pickup queue and its ring',
            () => {
              const p = playing();
              p.deliver(FAR);
              press('g');
              frame(p);
              return p;
            },
            gathered,
          ],
        ])('zooms, keeps %s, and sends nothing', (_state, drive, goesOn) => {
          const p = drive();
          const rings = [vi.spyOn(p.shell.scene!, 'showPressMarker'), vi.spyOn(p.shell.scene!, 'liftPressMarker')];
          const sentBefore = p.sent().length;
          const zoomBefore = p.shell.session.zoom.factor;
          pinch(p, target);
          expect(p.shell.session.zoom.factor).toBeCloseTo(zoomBefore * 1.2, 9);
          expect(
            p
              .sent()
              .slice(sentBefore)
              .filter((message) => message.tag !== 'move'),
          ).toEqual([]);
          expect(rings.map((ring) => ring.mock.calls)).toEqual([[], []]);
          goesOn(p);
        });
      });
    });

    it('keeps following through Q with the leader targeted, which takes the nightmare as with nothing targeted, walking nowhere', () => {
      const p = following();
      onCanvas(p);
      p.deliver(entityFrame({ id: 'monster:1', kind: 'monster', x: 13, z: 12 }));
      press('q');
      expect([follows(p), p.shell.session.followsLeader]).toEqual([[{ tag: 'follow', payload: { on: true, leaderId: 'bren' } }], true]);
      expect([p.shell.session.target, p.shell.session.engaged, p.shell.session.queue]).toEqual(['monster:1', true, []]);
      expect(p.shell.session.predictor.walk).toBeUndefined();
    });

    it('keeps following through Tab and through Q with a target', () => {
      const p = following();
      onCanvas(p);
      p.deliver(entityFrame({ id: 'monster:1', kind: 'monster', x: 13, z: 12 }));
      p.deliver(entityFrame({ id: 'monster:2', kind: 'monster', x: 9, z: 12 }));
      press('Tab');
      press('q');
      expect(follows(p)).toHaveLength(1);
      expect([p.shell.session.target, ...p.shell.session.queue].sort()).toEqual(['monster:1', 'monster:2']);
    });

    it("gathers the nearest drop of their own from a finger's pickup orb, ending Follow", () => {
      Object.defineProperty(window.navigator, 'maxTouchPoints', { value: 1, configurable: true });
      onTestFinished(() => {
        Object.defineProperty(window.navigator, 'maxTouchPoints', { value: 0, configurable: true });
      });
      const p = following();
      for (const [lootId, x] of [
        ['near', 9.5],
        ['next', 9],
      ] as const)
        p.deliver({ tag: 'loot', payload: { lootId, x, z: 10.5, contents: { kind: 'trophy', monsterKind: 'ghost' } } });
      container.querySelector<HTMLButtonElement>('button[aria-label="Pick up"]')!.click();
      expect(follows(p).at(-1)).toEqual({ tag: 'follow', payload: { on: false } });
      for (let frames = 0; frames < 20; frames += 1) frame(p);
      expect(pickUps(p)).toEqual(['near']);
    });

    it("ends autorun from a finger's pickup orb with no drop of their own nearby", () => {
      Object.defineProperty(window.navigator, 'maxTouchPoints', { value: 1, configurable: true });
      onTestFinished(() => {
        Object.defineProperty(window.navigator, 'maxTouchPoints', { value: 0, configurable: true });
      });
      const p = playing();
      p.shell.session.takeMovement('autorun');
      p.shell.session.startAutorun(undefined);
      container.querySelector<HTMLButtonElement>('button[aria-label="Pick up"]')!.click();
      expect(p.shell.session.predictor.walk).toBeUndefined();
    });
  });

  describe('Tab and Q', () => {
    const keyDown = (key: string, target: EventTarget = window, init: KeyboardEventInit = {}): boolean =>
      target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }));

    /** A player at (10, 10) facing south, with a nightmare 2 m south and another 2 m east, both on the canvas `onCanvas` lays out. */
    function amongNightmares() {
      const p = playing();
      onCanvas(p);
      p.deliver(entityFrame({ id: 'monster:1', kind: 'monster', x: 10, z: 12 }));
      p.deliver(entityFrame({ id: 'monster:2', kind: 'monster', x: 12, z: 10 }));
      return p;
    }

    it('cycles the nightmares on screen on Tab in the world, keeping the focus where it is on a press and on its repeats', () => {
      const p = amongNightmares();
      expect(keyDown('Tab')).toBe(false);
      expect(p.shell.session.target).toBe('monster:1');
      expect(keyDown('Tab', window, { repeat: true })).toBe(false);
      expect(p.shell.session.target).toBe('monster:1');
      expect(keyDown('Tab')).toBe(false);
      expect(p.shell.session.target).toBe('monster:2');
      expect(p.shell.session.predictor.walk).toBeUndefined();
    });

    it('leaves Tab to move the focus from a focused HUD button and from the chat field', () => {
      const p = amongNightmares();
      const walk = container.querySelector<HTMLButtonElement>('button[aria-label="Walk"]')!;
      walk.focus();
      expect(keyDown('Tab', walk)).toBe(true);
      keyDown('Enter');
      expect(p.shell.controller.isChatInputFocused).toBe(true);
      expect(keyDown('Tab', p.shell.hud.chatInput)).toBe(true);
      expect(p.shell.session.target).toBeUndefined();
    });

    it("targets the next nightmare on screen from a finger's next-target orb, walking nowhere", () => {
      Object.defineProperty(window.navigator, 'maxTouchPoints', { value: 1, configurable: true });
      onTestFinished(() => {
        Object.defineProperty(window.navigator, 'maxTouchPoints', { value: 0, configurable: true });
      });
      const p = amongNightmares();
      p.deliver(entityFrame({ id: 'monster:3', kind: 'monster', x: 60, z: 60 }));
      const orb = container.querySelector<HTMLButtonElement>('button[aria-label="Next target"]')!;
      const picked = [1, 2, 3].map(() => {
        orb.click();
        return p.shell.session.target;
      });
      expect(picked).toEqual(['monster:1', 'monster:2', 'monster:1']);
      expect(p.shell.session.predictor.walk).toBeUndefined();
    });

    it('does nothing on Tab with no nightmare on the screen', () => {
      const p = playing();
      onCanvas(p);
      p.deliver(entityFrame({ id: 'monster:1', kind: 'monster', x: 60, z: 60 }));
      keyDown('Tab');
      expect(p.shell.session.target).toBeUndefined();
      expect(p.tags()).not.toContain('target');
    });

    it('takes the nightmare toward the aim on Q with nothing targeted and lines up the next behind it, and not with a modifier, held, or the chat open', () => {
      const p = amongNightmares();
      keyDown('q', window, { ctrlKey: true });
      keyDown('q', window, { repeat: true });
      keyDown('Enter');
      keyDown('q', p.shell.hud.chatInput);
      expect(p.shell.session.target).toBeUndefined();

      p.shell.hud.closeChat();
      keyDown('q');
      expect([p.shell.session.target, p.shell.session.engaged, p.shell.session.queue]).toEqual(['monster:1', true, []]);
      keyDown('q');
      expect(p.shell.session.queue).toEqual(['monster:2']);
    });
  });

  describe('the slot 1 toggle', () => {
    const GHOST = 'monster:1';
    const engageButton = (): HTMLButtonElement => container.querySelector<HTMLButtonElement>('.hud-slot--act')!;
    const named = (node: HTMLElement): string | null => node.getAttribute('aria-label');
    const pressOne = (init: KeyboardEventInit = {}): boolean =>
      window.dispatchEvent(new KeyboardEvent('keydown', { key: '1', code: 'Digit1', cancelable: true, ...init }));
    const engages = (p: ReturnType<typeof playing>) => p.sent().flatMap((message) => (message.tag === 'engage' ? [message.payload] : []));

    function withGhost() {
      const p = playing();
      p.deliver(entityFrame({ id: GHOST, kind: 'monster', name: 'Ghost', x: 12, z: 10 }));
      return p;
    }

    /** A Healer with the Moonstone in the off hand and the main hand empty, beside Bren and a Ghost. */
    function healing() {
      const p = withGhost();
      p.deliver(progressionFrame('healer', { touch: 1 }));
      p.deliver(inventoryFrame(carrying({ worn: [item('moonstone')] })));
      return p;
    }

    it('leads the belt as Attack, the gaze lock and Walk at its end, grayed out until it can act on the target', () => {
      const p = withGhost();
      expect([...container.querySelectorAll<HTMLElement>('.hud-slots button')].map(named)).toEqual(['Attack', 'Lock facing', 'Walk']);
      expect(engageButton().disabled).toBe(true);
      expect(engageButton().getAttribute('aria-pressed')).toBe('false');
      p.shell.session.selectEntity(PUGNAX);
      expect(engageButton().disabled).toBe(true);
      p.shell.session.selectEntity('bren');
      expect(engageButton().disabled).toBe(true);
      p.shell.session.selectEntity(GHOST);
      expect(engageButton().disabled).toBe(false);
    });

    it('leaves the gaze lock to its own button and the F key, under the same gates as the 1 key, enabled with nothing targeted and pressed while the facing is held', () => {
      const p = withGhost();
      const lock = container.querySelector<HTMLButtonElement>('.hud-slot--lock')!;
      const pressF = (init: KeyboardEventInit = {}): boolean =>
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', code: 'KeyF', cancelable: true, ...init }));
      expect([lock.disabled, lock.getAttribute('aria-pressed')]).toEqual([false, 'true']);
      pressF();
      expect([p.shell.session.facingFree, lock.getAttribute('aria-pressed')]).toEqual([true, 'false']);
      pressF();
      expect([p.shell.session.facingFree, lock.getAttribute('aria-pressed')]).toEqual([false, 'true']);

      p.shell.session.selectEntity(GHOST);
      expect(p.shell.session.gazeLocked).toBe(true);
      pressF();
      expect([p.shell.session.gazeLocked, p.shell.session.engaged, lock.getAttribute('aria-pressed')]).toEqual([false, false, 'false']);
      pressF({ ctrlKey: true });
      expect(p.shell.session.gazeLocked).toBe(false);
      lock.click();
      expect([p.shell.session.gazeLocked, lock.getAttribute('aria-pressed')]).toEqual([true, 'true']);
      p.shell.controller.setChatInputFocused(true);
      pressF();
      expect(p.shell.session.gazeLocked).toBe(true);
      expect(engages(p)).toEqual([]);
    });

    it('is named for what it does at the target, Mend at a dreamer and Attack at a nightmare for a Healer with the Moonstone, keeping its look grayed out and its element', () => {
      const p = healing();
      const before = engageButton();
      p.shell.session.selectEntity('bren');
      expect([named(engageButton()), engageButton().disabled]).toEqual(['Mend', false]);
      p.shell.session.selectEntity(GHOST);
      expect([named(engageButton()), engageButton().disabled]).toEqual(['Attack', false]);
      p.shell.session.pressOwnFrame();
      expect(named(engageButton())).toBe('Mend');
      p.deliver({ tag: 'condition', payload: { entityId: 'bren', condition: 'fallen' } });
      p.shell.session.selectEntity('bren');
      expect([named(engageButton()), engageButton().dataset['look']]).toEqual(['Raise', 'raise']);
      p.shell.session.select(undefined);
      expect([named(engageButton()), engageButton().disabled]).toEqual(['Raise', true]);
      expect(engageButton()).toBe(before);
    });

    it('toggles on key 1, with Shift held too but never with Alt, Ctrl, or Cmd, and on a click, lit while on', () => {
      const p = withGhost();
      p.shell.session.selectEntity(GHOST);
      pressOne();
      expect(engageButton().getAttribute('aria-pressed')).toBe('true');
      pressOne({ repeat: true });
      for (const modifier of ['altKey', 'ctrlKey', 'metaKey']) pressOne({ [modifier]: true });
      expect(p.shell.session.engaged).toBe(true);
      pressOne({ key: '!', shiftKey: true });
      expect(engageButton().getAttribute('aria-pressed')).toBe('false');
      engageButton().click();
      expect(engageButton().getAttribute('aria-pressed')).toBe('true');
      engageButton().click();
      expect(engages(p)).toEqual([{ on: true }, { on: false }, { on: true }, { on: false }]);
    });

    it('switches Walk on R, but not on R with Alt, Ctrl, or Cmd held, a chord of the system, nor on Shift alone', () => {
      const p = playing();
      const pressR = (init: KeyboardEventInit = {}): boolean =>
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', code: 'KeyR', cancelable: true, ...init }));
      for (const modifier of ['altKey', 'ctrlKey', 'metaKey']) pressR({ [modifier]: true });
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift', code: 'ShiftLeft', shiftKey: true, cancelable: true }));
      expect(p.shell.session.walking).toBe(false);
      pressR();
      expect(p.shell.session.walking).toBe(true);
    });

    it('stays on from a dreamer to a nightmare for a Healer with the Moonstone, turning from Mend to Attack and keeping its element', () => {
      const p = healing();
      const before = engageButton();
      p.shell.session.selectEntity('bren');
      pressOne();
      p.shell.session.selectEntity(GHOST);
      p.shell.session.runTick(performance.now());
      expect([named(engageButton()), engageButton().getAttribute('aria-pressed'), engageButton().disabled]).toEqual(['Attack', 'true', false]);
      pressOne();
      expect(engageButton()).toBe(before);
      expect(engages(p)).toEqual([{ on: true }, { on: true }, { on: false }]);
    });

    it.each<[string, (p: ReturnType<typeof playing>) => void]>([
      ['an overlay is up', (p) => (p.shell.controller.presentedOverlay = { kind: 'gameMenu' })],
      ['the chat input has focus', (p) => p.shell.hud.chatInput.dispatchEvent(new FocusEvent('focus'))],
    ])('leaves slot 1 alone on key 1 while %s', (_label, arrange) => {
      const p = withGhost();
      p.shell.session.selectEntity(GHOST);
      arrange(p);
      pressOne();
      expect(p.shell.session.engaged).toBe(false);
      expect(engages(p)).toEqual([]);
    });

    it('goes off and grays out with the target', () => {
      const p = withGhost();
      p.shell.session.selectEntity(GHOST);
      pressOne();
      p.deliver({ tag: 'leave', payload: { entityId: GHOST, leftGame: false } });
      p.shell.session.runTick(performance.now());
      expect(engageButton().getAttribute('aria-pressed')).toBe('false');
      expect(engageButton().disabled).toBe(true);
    });

    it('keeps its element across energy frames', () => {
      const p = withGhost();
      p.shell.session.selectEntity(GHOST);
      const before = engageButton();
      for (const balanceCurrent of [90, 91, 92]) p.deliver({ tag: 'energy', payload: { ...fullPools(NO_STATS), balanceCurrent } });
      pressOne();
      expect(engageButton()).toBe(before);
    });
  });

  describe('the ability slots', () => {
    const pressKey = (digit: number, init: KeyboardEventInit = {}): boolean =>
      window.dispatchEvent(new KeyboardEvent('keydown', { key: String(digit), code: `Digit${digit}`, cancelable: true, ...init }));
    const uses = (p: ReturnType<typeof playing>) => p.sent().flatMap((message) => (message.tag === 'useAbility' ? [message.payload.abilityId] : []));
    const brace = (): HTMLButtonElement => container.querySelector<HTMLButtonElement>('button[aria-label="Brace"]')!;

    /** A Fighter who has learned Brace. */
    function bracing() {
      const p = playing();
      p.deliver(progressionFrame('fighter', { strike: 1, guard: 1, brace: 1 }));
      return p;
    }

    it('follows slot 1 on the belt and uses its ability on its key, ignoring a held key, one with Alt, Ctrl, or Cmd, and a key with no ability', () => {
      const p = bracing();
      expect([...container.querySelectorAll<HTMLElement>('.hud-slots button')].map((node) => node.getAttribute('aria-label'))).toEqual([
        'Attack',
        'Brace',
        'Lock facing',
        'Walk',
      ]);
      for (const modifier of ['altKey', 'ctrlKey', 'metaKey']) pressKey(2, { [modifier]: true });
      expect(uses(p)).toEqual([]);
      pressKey(2);
      pressKey(2, { repeat: true });
      pressKey(3);
      expect(uses(p)).toEqual(['brace']);
      // Its answer frees the belt for a click.
      p.deliver({ tag: 'cooldowns', payload: { globalSeconds: 0, cooldowns: [] } });
      brace().click();
      expect(uses(p)).toEqual(['brace', 'brace']);
    });

    it.each<[string, (p: ReturnType<typeof playing>) => void]>([
      ['an overlay is up', (p) => (p.shell.controller.presentedOverlay = { kind: 'gameMenu' })],
      ['the chat input has focus', (p) => p.shell.hud.chatInput.dispatchEvent(new FocusEvent('focus'))],
    ])('uses nothing on its key while %s', (_label, arrange) => {
      const p = bracing();
      arrange(p);
      pressKey(2);
      expect(uses(p)).toEqual([]);
    });

    it('sweeps while the cooldown the server sent runs, keeping its element across energy frames', () => {
      const p = bracing();
      const before = brace();
      p.deliver({ tag: 'cooldowns', payload: { globalSeconds: 0.75, cooldowns: [{ abilityId: 'brace', seconds: 15 }] } });
      const sweep = before.querySelector('.hud-sweep');
      expect([before.disabled, sweep?.classList.contains('hidden')]).toEqual([true, false]);
      for (const balanceCurrent of [90, 91, 92]) p.deliver({ tag: 'energy', payload: { ...fullPools(NO_STATS), balanceCurrent } });
      pressKey(2);
      expect(uses(p)).toEqual([]);
      expect(brace()).toBe(before);
      expect(before.querySelector('.hud-sweep')).toBe(sweep);
    });
  });

  describe('the target frame', () => {
    const GHOST = 'monster:1';
    const frames = (): HTMLElement[] => [...container.querySelectorAll<HTMLElement>('.hud-unit--target')];
    const shown = (): { name: string | null | undefined; health: string | undefined }[] =>
      frames()
        .filter((frame) => !frame.classList.contains('hidden'))
        .map((frame) => ({
          name: frame.querySelector('.hud-unit__name')?.textContent,
          health: frame.querySelector<HTMLElement>('.hud-bar__fill')?.style.width,
        }));

    /** A Healer targeting a Ghost to the south-east. */
    function healing() {
      const p = playing();
      p.deliver(progressionFrame('healer', { touch: 1 }));
      p.deliver(entityFrame({ id: GHOST, kind: 'monster', name: 'Ghost', x: 12, z: 11 }));
      return p;
    }

    it('selects the body a press lands on and shows its frame, from its condition until the server sends its health', () => {
      const p = healing();
      const pointer = onCanvas(p);
      expect(shown()).toEqual([]);

      p.canvas.dispatchEvent(pointer('pointerdown', p.shell.pagePointOf(GHOST)!));
      window.dispatchEvent(pointer('pointerup', p.shell.pagePointOf(GHOST)!));
      expect(p.sent()).toContainEqual({ tag: 'target', payload: { targetId: GHOST } });
      expect(shown()).toEqual([{ name: 'Ghost', health: '100.00%' }]);

      p.deliver({ tag: 'condition', payload: { entityId: GHOST, condition: 'wounded' } });
      p.deliver({ tag: 'vitals', payload: { entityId: GHOST, health: 0.42 } });
      expect(shown()).toEqual([{ name: 'Ghost', health: '42.00%' }]);
    });

    /** What a body in the world reads: its name, and the widths its bar is painted in, the ground and then the fill. */
    function worldPlates(p: ReturnType<typeof playing>) {
      const paintedOn = recordCanvases();
      return (entityId: string): { name: string | undefined; bar: number[] } | undefined => {
        const { namePlaque, healthBar } = entityStateOf(p.shell.scene!, entityId);
        if (namePlaque === undefined && healthBar === undefined) return undefined;
        return {
          name: namePlaque && paintedOn(canvasOf(namePlaque)).texts[0]?.text,
          bar: healthBar === undefined ? [] : paintedOn(canvasOf(healthBar)).fills.map(({ width }) => width),
        };
      };
    }

    it('empties the Health of a target that falls, on its frame and in the world, before the server sends its next share', () => {
      const p = healing();
      const plateOf = worldPlates(p);
      p.shell.session.selectEntity('bren');
      p.deliver({ tag: 'condition', payload: { entityId: 'bren', condition: 'hurt' } });
      p.deliver({ tag: 'vitals', payload: { entityId: 'bren', health: 0.4 } });
      expect(plateOf('bren')).toEqual({ name: 'Bren', bar: [54, 20] });

      p.deliver({ tag: 'condition', payload: { entityId: 'bren', condition: 'fallen' } });
      expect(shown()).toEqual([{ name: 'Bren', health: '0.00%' }]);
      expect(plateOf('bren')).toEqual({ name: 'Bren', bar: [54] });
    });

    it('names in the world whom a mouse points at until it moves off them or leaves the play field, and no one under a finger', () => {
      const p = healing();
      const plateOf = worldPlates(p);
      const { rest, frame } = resting(p);
      const ghost = p.shell.pagePointOf(GHOST)!;
      rest(ghost);
      expect(plateOf(GHOST)).toEqual({ name: 'Ghost', bar: [] });
      rest({ x: 170, y: 60 });
      expect(plateOf(GHOST)).toBeUndefined();
      rest(ghost);
      document.documentElement.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse' }));
      frame();
      expect(plateOf(GHOST)).toBeUndefined();
      rest(ghost, 'touch');
      expect(plateOf(GHOST)).toBeUndefined();
    });

    it('frames the dreamer a press on the name in the Players list targets, in place of the target before', () => {
      const p = healing();
      p.shell.session.selectEntity(GHOST);
      p.press('Bren');
      expect(p.shell.session.target).toBe('bren');

      p.deliver({ tag: 'vitals', payload: { entityId: GHOST, health: 0.9 } });
      p.deliver({ tag: 'vitals', payload: { entityId: 'bren', health: 0.35 } });
      expect(shown()).toEqual([{ name: 'Bren', health: '35.00%' }]);
      expect(frames()).toHaveLength(1);
    });

    it("clears the target on a press at its frame's ✕", () => {
      const p = healing();
      p.shell.session.selectEntity(GHOST);
      frames()[0]!.querySelector<HTMLButtonElement>('button[aria-label="Clear target"]')!.click();
      expect(p.shell.session.target).toBeUndefined();
      expect(p.sent().at(-1)).toEqual({ tag: 'target', payload: {} });
      expect(shown()).toEqual([]);
    });

    it('keeps its elements and the names in the Players list across energy and vitals frames that change nothing they show', () => {
      const p = healing();
      p.shell.session.selectEntity(GHOST);
      p.deliver({ tag: 'vitals', payload: { entityId: GHOST, health: 0.5 } });
      const elements = (): Element[] => [
        ...frames().flatMap((frame) => [frame, ...frame.querySelectorAll('*')]),
        ...container.querySelectorAll('.hud-list--players button'),
      ];
      const before = elements();

      for (const balanceCurrent of [90, 91, 92]) p.deliver({ tag: 'energy', payload: { ...fullPools(NO_STATS), balanceCurrent } });
      p.deliver({ tag: 'vitals', payload: { entityId: GHOST, health: 0.5 } });
      p.deliver({ tag: 'vitals', payload: { entityId: GHOST, health: 0.4 } });

      expect(elements()).toHaveLength(before.length);
      elements().forEach((node, index) => expect(node).toBe(before[index]));
      expect(shown()[0]?.health).toBe('40.00%');
    });

    it("names the target's condition and the lock in the frame's accessible name alone, keeping its elements through the lock and its end", () => {
      const p = healing();
      const label = (): string | null => frames()[0]!.getAttribute('aria-label');
      const elements = (): Element[] => frames().flatMap((frame) => [frame, ...frame.querySelectorAll('*')]);
      p.shell.session.selectEntity(GHOST);
      const before = elements();
      const text = frames()[0]!.textContent;
      expect(label()).toBe('Target, hale, facing locked');

      p.shell.session.toggleGazeLock();
      expect(label()).toBe('Target, hale');
      expect(frames()[0]!.textContent).toBe(text);
      for (const balanceCurrent of [90, 91]) p.deliver({ tag: 'energy', payload: { ...fullPools(NO_STATS), balanceCurrent } });
      p.deliver({ tag: 'condition', payload: { entityId: GHOST, condition: 'failing' } });
      p.deliver({ tag: 'vitals', payload: { entityId: GHOST, health: 0.2 } });
      expect(label()).toBe('Target, failing');
      p.shell.session.toggleGazeLock();
      expect(label()).toBe('Target, failing, facing locked');
      elements().forEach((node, index) => expect(node).toBe(before[index]));
      expect(elements()).toHaveLength(before.length);
    });

    it('targets the player on a press at their own frame, or their own name in Players, framed from their own energy, Healer or not', () => {
      const p = playing();
      const own = container.querySelector<HTMLButtonElement>('.hud-unit--self')!;
      p.deliver({ tag: 'energy', payload: { ...fullPools(NO_STATS), healthCurrent: 30 } });
      own.querySelector<HTMLElement>('.hud-unit__name')!.click();
      expect(p.shell.session.target).toBe('self');
      expect(own.getAttribute('aria-pressed')).toBe('true');
      expect(own.querySelector('.hud-unit__name')?.textContent).toBe('Tester');
      expect(shown()).toEqual([{ name: 'Tester', health: '30.00%' }]);
      expect(p.sent()).toEqual([{ tag: 'target', payload: { targetId: 'self' } }]);

      container.querySelector<HTMLButtonElement>('button[aria-label="Walk"]')!.click();
      expect(p.sent()).toHaveLength(1);

      p.shell.session.select(undefined);
      expect(own.getAttribute('aria-pressed')).toBe('false');
      p.deliver(progressionFrame('healer', { touch: 1 }));
      expect(own.querySelector('.hud-unit__traits')?.textContent).toBe('Vigils · Healer');
      p.press('Tester');
      expect(p.shell.session.target).toBe('self');
      expect(shown()).toEqual([{ name: 'Tester', health: '30.00%' }]);
      expect(frames()).toHaveLength(1);
    });

    it('gives way to the fallen notice while the player lies fallen', () => {
      const p = healing();
      p.shell.session.selectEntity(GHOST);
      p.deliver({ tag: 'condition', payload: { entityId: 'self', condition: 'fallen' } });
      expect(shown()).toEqual([]);
      p.deliver({ tag: 'condition', payload: { entityId: 'self', condition: 'grazed' } });
      expect(shown().map((frame) => frame.name)).toEqual(['Ghost']);
    });
  });

  it("sends each of a master's buttons as the request it names, from taking the trial to turning it in and taking back the talent points spent, as the frames feed the panel", () => {
    const p = playing();
    const panel = container.querySelector('.service-panel')!;
    expect(panel.classList.contains('hidden')).toBe(true);
    p.shell.session.pressEntity(PUGNAX);
    expect(panel.classList.contains('hidden')).toBe(false);

    p.press('Ask for the trial');
    p.deliver({ tag: 'quests', payload: { active: [{ questId: 'fighter-trial', progress: [0] }], done: [], bounties: [] } });
    expect(panel.textContent).toContain('Drive off a nightmare. 0 of 1');
    p.deliver({ tag: 'quests', payload: { active: [{ questId: 'fighter-trial', progress: [1] }], done: [], bounties: [] } });
    p.press('Become a Fighter');
    p.deliver({ tag: 'quests', payload: { active: [], done: ['fighter-trial'], bounties: [] } });
    p.deliver(progressionFrame('fighter', { strike: 1 }));
    expect(panel.textContent).not.toContain('Reset talents');
    p.deliver(progressionFrame('fighter', { strike: 1, guard: 1 }, 2));
    const reset = (): HTMLButtonElement => panel.querySelector('.service-reset button')!;
    const grayed = [99, 100].map((coins) => {
      p.deliver(inventoryFrame(carrying({ coins })));
      return [reset().getAttribute('aria-label'), reset().disabled];
    });
    expect(grayed).toEqual([
      ['Reset talents for 100c', true],
      ['Reset talents for 100c', false],
    ]);
    reset().click();

    // The `interact` sends the player's position before it, which is no request to the master.
    expect(p.sent().filter((message) => message.tag !== 'move')).toEqual([
      { tag: 'target', payload: { targetId: PUGNAX } },
      { tag: 'interact', payload: { carrierId: PUGNAX } },
      { tag: 'acceptQuest', payload: { carrierId: PUGNAX, questId: 'fighter-trial' } },
      { tag: 'turnInQuest', payload: { carrierId: PUGNAX, questId: 'fighter-trial' } },
      { tag: 'resetTalents', payload: { carrierId: PUGNAX } },
    ]);
    closePanel();
    expect(panel.classList.contains('hidden')).toBe(true);
  });

  it('learns a talent from the Talents window, which N opens, only where the tree allows it and outside a fight', () => {
    const p = playing();
    // A level-5 Healer has four points: two in Depth open the second row, and two are left.
    p.deliver(progressionFrame('healer', { touch: 1, depth: 2 }, 5));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'n', cancelable: true }));
    expect(p.shell.hud.isWindowOpen('talents')).toBe(true);
    const click = (talentId: string): void => {
      container.querySelector(`.hud-window--talents [data-talent="${talentId}"]`)!.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    };
    const spent = (): SomnioMessage[] => p.sent().filter((message) => message.tag === 'spendTalent');
    click('drawn-breath');
    expect(spent()).toEqual([{ tag: 'spendTalent', payload: { talentId: 'drawn-breath' } }]);
    p.deliver(progressionFrame('healer', { touch: 1, depth: 2, 'drawn-breath': 1 }, 5));
    // Drawn Breath taken, its either-or partner stays shut.
    click('giving-hands');
    expect(spent()).toHaveLength(1);
    p.deliver({ tag: 'fight', payload: { on: true } });
    click('depth');
    expect(spent()).toHaveLength(1);
    p.deliver({ tag: 'fight', payload: { on: false } });
    click('depth');
    expect(spent()).toEqual([
      { tag: 'spendTalent', payload: { talentId: 'drawn-breath' } },
      { tag: 'spendTalent', payload: { talentId: 'depth' } },
    ]);
  });

  it('keeps the Talents window across energy frames, and rebuilds it for a new inventory or progression', () => {
    const p = playing();
    const wearingSet = (): SomnioMessage => inventoryFrame(carrying({ worn: setOf(9, 'healer') }));
    p.deliver(progressionFrame('healer', { touch: 1, depth: 2 }, 5));
    p.deliver(wearingSet());
    p.shell.hud.openWindow('talents');
    const shown = (): Element[] => [...container.querySelectorAll('.hud-window--talents *')];
    const depth = (): Element => container.querySelector('.hud-window--talents [data-talent="depth"]')!;
    const before = shown();
    p.deliver({ tag: 'energy', payload: fullPools(NO_STATS) });
    p.shell.render();
    expectSameElements(shown(), before);
    const kept = depth();
    p.deliver(wearingSet());
    expect(depth()).not.toBe(kept);
    const worn = depth();
    p.deliver(progressionFrame('healer', { touch: 1, depth: 2 }, 5));
    expect(depth()).not.toBe(worn);
  });

  it("grays a master's Reset in a fight and sends nothing for it", () => {
    const p = playing();
    p.deliver(progressionFrame('fighter', { strike: 1, guard: 1 }, 2));
    p.deliver(inventoryFrame(carrying({ coins: 100 })));
    p.shell.session.pressEntity(PUGNAX);
    p.deliver({ tag: 'fight', payload: { on: true } });
    const reset = container.querySelector<HTMLButtonElement>('.service-reset button')!;
    expect([reset.disabled, container.querySelector('.service-panel')!.textContent]).toEqual([
      true,
      expect.stringContaining('Not while a nightmare fights you.'),
    ]);
    p.shell.session.resetTalents();
    expect(p.sent().filter((message) => message.tag === 'resetTalents')).toEqual([]);
  });

  it('gives a quest up from the Quest log alone, which L opens and closes, once the card it opens is answered', () => {
    const p = playing();
    const abandoned = () => p.sent().filter((message) => message.tag === 'abandonQuest');
    p.deliver({ tag: 'quests', payload: { active: [{ questId: 'fighter-trial', progress: [0] }], done: [], bounties: [] } });
    p.shell.session.pressEntity(PUGNAX);
    const press = (key: string): boolean => window.dispatchEvent(new KeyboardEvent('keydown', { key, cancelable: true }));
    press('l');
    expect(p.shell.hud.isWindowOpen('quests')).toBe(true);
    container.querySelector<HTMLButtonElement>(`.hud-window--quests button[aria-label="Give up The Fighters' Trial"]`)!.click();
    const card = container.querySelector('.give-up-card')!;
    expect([card.classList.contains('hidden'), card.querySelector('p')!.textContent]).toEqual([
      false,
      `Give up "The Fighters' Trial"? You can take it again from Pugnax.`,
    ]);
    // It is no overlay: the world keeps its input behind it.
    expect([p.shell.controller.presentedOverlay, abandoned()]).toEqual([undefined, []]);
    card.querySelector<HTMLButtonElement>('.fantasy-button--danger')!.click();
    expect(card.classList.contains('hidden')).toBe(true);
    press('L');
    expect(p.shell.hud.isWindowOpen('quests')).toBe(false);
    expect(abandoned()).toEqual([{ tag: 'abandonQuest', payload: { questId: 'fighter-trial' } }]);
  });

  it("sends the shopkeeper's buttons as the trades they name, and holds them from a trade until a moment after its answer", () => {
    let clock = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => clock);
    const p = playing();
    const cudgel = item('cudgel');
    const dagger = item('dagger');
    p.deliver(entityFrame({ id: MERCUS, kind: 'npc', name: 'Mercus', x: 9, z: 9, service: 'shopkeeper' }));
    p.deliver(inventoryFrame(carrying({ coins: 100, bag: [cudgel] })));
    p.shell.session.pressEntity(MERCUS);
    const panel = container.querySelector('.service-panel')!;
    const action = (good: string): HTMLButtonElement => panel.querySelector(`[data-good="${good}"] button`)!;
    const goods = [item('dagger', 'good-dagger'), item('cap', 'good-cap')].map(itemMessage);
    p.deliver({ tag: 'goods', payload: { carrierId: MERCUS, day: 3, goods } });

    action('good-dagger').click();
    expect(action('good-cap').disabled).toBe(true);
    p.deliver(
      inventoryFrame(carrying({ coins: 40, bag: [cudgel, dagger] }), { trade: { kind: 'bought', baseId: 'dagger', tier: 1, rarity: 'common', coins: 60 } }),
    );
    clock += 600;
    p.shell.session.runTick(clock);
    expect(action('good-cap').disabled).toBe(false);
    // Sold from the bag in the Character window, which stands beside his panel.
    const bagged = container.querySelector('.hud-window--character [data-item="cudgel-1"]')!;
    bagged.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 1, pointerType: 'mouse', button: 2 }));
    bagged.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    p.deliver(
      inventoryFrame(carrying({ coins: 55, bag: [dagger] }), { trade: { kind: 'sold', baseId: 'cudgel', tier: 1, rarity: 'common', coins: 15 } }, [cudgel]),
    );
    clock += 600;
    p.shell.session.runTick(clock);
    panel.querySelectorAll<HTMLButtonElement>('.service-tabs [role="tab"]')[1]!.click();
    panel.querySelector<HTMLButtonElement>('[data-item="cudgel-1"] button')!.click();

    // The tick reports the player's position too, which is no trade.
    expect(p.sent().filter((message) => message.tag !== 'move')).toEqual([
      { tag: 'target', payload: { targetId: MERCUS } },
      { tag: 'interact', payload: { carrierId: MERCUS } },
      { tag: 'askGoods', payload: { carrierId: MERCUS } },
      { tag: 'buy', payload: { carrierId: MERCUS, itemId: 'good-dagger' } },
      { tag: 'sell', payload: { carrierId: MERCUS, itemId: cudgel.id } },
      { tag: 'buyBack', payload: { carrierId: MERCUS, itemId: cudgel.id } },
    ]);
  });

  describe('the window sounds', () => {
    afterEach(() => {
      Object.defineProperty(window.navigator, 'maxTouchPoints', { value: 0, configurable: true });
    });

    /** Every cue the shell asks its engine for from here on. */
    function hearing(p: ReturnType<typeof playing>): () => string[] {
      const play = vi.spyOn(p.shell.sound, 'play');
      return () => play.mock.calls.map(([cue]) => cue);
    }

    it('plays a window the player opens and closes on its key, its ✕, the quest tracker\'s "+N more", and Escape', () => {
      const p = playing();
      p.deliver({
        tag: 'quests',
        payload: {
          active: ['restless-graves', 'cracked-skulls', 'into-the-crypt', 'fighter-trial'].map((questId) => ({ questId, progress: [0] })),
          done: [],
          bounties: [],
        },
      });
      const cues = hearing(p);
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'o', cancelable: true }));
      container.querySelector<HTMLButtonElement>('button[aria-label="Close Players"]')!.click();
      container.querySelector<HTMLButtonElement>('.hud-tracker__more')!.click();
      expect(p.shell.hud.isWindowOpen('quests')).toBe(true);
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
      expect(cues()).toEqual(['ui-open', 'ui-close', 'ui-open', 'ui-close']);
    });

    it("plays a finger's sheet button opening a window, and nothing for the window brought forward again, nor for the windows the session closes as it ends", () => {
      Object.defineProperty(window.navigator, 'maxTouchPoints', { value: 1, configurable: true });
      const p = playing();
      const cues = hearing(p);
      const sheetButton = (label: string): HTMLButtonElement =>
        [...container.querySelectorAll<HTMLButtonElement>('.hud-sheet__item')].find((node) => node.textContent === label)!;
      sheetButton('Players').click();
      sheetButton('Character').click();
      sheetButton('Character').click();
      expect(p.shell.hud.isWindowOpen('character')).toBe(true);
      p.shell.controller.logOut();
      expect([p.shell.hud.isWindowOpen('character'), cues()]).toEqual([false, ['ui-open', 'ui-open']]);
    });
  });

  describe('the big map', () => {
    const { innerWidth, innerHeight } = window;

    afterEach(() => layOut(innerWidth, innerHeight));

    const pressKey = (init: KeyboardEventInit): boolean =>
      document.body.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }));

    it('opens and closes on M, whatever Caps Lock writes, and not on Shift+M, on a repeat, or in the chat', () => {
      const p = playing();
      const open = (): boolean => p.shell.hud.isWindowOpen('map');
      pressKey({ key: 'M', shiftKey: true });
      const opened = [open()];
      pressKey({ key: 'm', repeat: true });
      opened.push(open());
      p.shell.hud.openChat();
      p.shell.hud.chatInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'm', bubbles: true, cancelable: true }));
      opened.push(open());
      p.shell.hud.closeChat();
      pressKey({ key: 'm' });
      opened.push(open());
      pressKey({ key: 'M' });
      opened.push(open());
      expect(opened).toEqual([false, false, false, true, false]);
    });

    it("takes turns with a carrier's panel whichever opens first, in a window wide enough for both", () => {
      const p = playing();
      layOut(2560, 1300);
      const shown = () => ({ map: p.shell.hud.isWindowOpen('map'), panel: p.shell.session.servicePanel !== undefined });
      p.shell.session.pressEntity(PUGNAX);
      for (let time = 0; time <= 4000 && p.shell.session.predictor.walk !== undefined; time += 50) p.shell.session.runTick(time);
      expect(shown()).toEqual({ map: false, panel: true });
      pressKey({ key: 'm' });
      expect(shown()).toEqual({ map: true, panel: false });
      p.shell.session.pressEntity(PUGNAX);
      expect(shown()).toEqual({ map: false, panel: true });
    });
  });

  describe('at the shop, with the Character window to sell from', () => {
    const { innerWidth, innerHeight } = window;
    /** The narrowest window in which the Character window stands beside the shop's panel: the 16 px edges, 456 px, the 12 px gap, and 416 px. The next is one too narrow. */
    const WIDE = 916;
    const NARROW = WIDE - 1;

    afterEach(() => {
      Object.defineProperty(window.navigator, 'maxTouchPoints', { value: 0, configurable: true });
      layOut(innerWidth, innerHeight);
    });

    /** A player beside Mercus with a cap in the bag, on a mouse in a window `width` px wide or on a finger, before his panel opens. */
    function shopping(pointer: 'mouse' | 'finger', width = 1024) {
      if (pointer === 'finger') Object.defineProperty(window.navigator, 'maxTouchPoints', { value: 1, configurable: true });
      const p = playing();
      layOut(width, 600);
      p.deliver(entityFrame({ id: MERCUS, kind: 'npc', name: 'Mercus', x: 9, z: 9, service: 'shopkeeper' }));
      p.deliver(inventoryFrame(carrying({ coins: 100, bag: [item('cap')] })));
      const panel = container.querySelector('.service-panel')!;
      const open = (): void => p.shell.session.pressEntity(MERCUS);
      /** What stands open: the panel shown, the shop held open, the Character window and the tab it shows, and the Quest log. */
      const state = () => ({
        panel: !panel.classList.contains('hidden'),
        shop: p.shell.session.servicePanel !== undefined,
        character: p.shell.hud.isWindowOpen('character'),
        tab: container.querySelector('.hud-window--character [role="tab"][aria-selected="true"]')?.getAttribute('data-tab'),
        quests: p.shell.hud.isWindowOpen('quests'),
      });
      /** The state now, and again after an `energy` frame renders the shell once more. */
      const settled = () => {
        const now = state();
        p.deliver({ tag: 'energy', payload: fullPools(NO_STATS) });
        expect(state()).toEqual(now);
        return now;
      };
      const escape = (): boolean => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
      return { ...p, panel, open, state, settled, escape };
    }

    const SWAPPED = { panel: false, shop: true, character: true, tab: 'items', quests: false };
    const PANEL = { panel: true, shop: true, character: false, tab: 'items', quests: false };

    it.each([
      ['on a finger', 'finger', 1024],
      ['on a narrow mouse window', 'mouse', NARROW],
    ] as const)('brings the Character window in on its bag for the panel %s, and the panel back as it closes', (_label, pointer, width) => {
      const s = shopping(pointer, width);
      s.open();
      expect(s.settled()).toMatchObject({ panel: true, shop: true, character: false });
      s.press('Sell from bag');
      expect(s.settled()).toEqual(SWAPPED);
      container.querySelector<HTMLButtonElement>('button[aria-label="Close Character"]')!.click();
      expect(s.settled()).toEqual(PANEL);
    });

    it('plays the panel opening and closing on a press, and the Character window the player brings in for it on a narrow window', () => {
      const s = shopping('mouse', NARROW);
      const play = vi.spyOn(s.shell.sound, 'play');
      s.open();
      s.press('Sell from bag');
      container.querySelector<HTMLButtonElement>('button[aria-label="Close Character"]')!.click();
      expect(s.state()).toEqual(PANEL);
      closePanel();
      expect(play.mock.calls.map(([cue]) => cue)).toEqual(['ui-open', 'ui-open', 'ui-close', 'ui-close']);
    });

    it('plays nothing for the Character window the shop opens beside its panel on a wide window, but plays the player closing each on Escape', () => {
      const s = shopping('mouse', WIDE);
      const play = vi.spyOn(s.shell.sound, 'play');
      s.open();
      expect(s.state()).toEqual({ ...SWAPPED, panel: true });
      expect(play.mock.calls.map(([cue]) => cue)).toEqual(['ui-open']);
      s.escape();
      s.escape();
      expect([s.state(), play.mock.calls.map(([cue]) => cue)]).toEqual([{ ...PANEL, panel: false, shop: false }, ['ui-open', 'ui-close', 'ui-close']]);
    });

    it('keeps the window brought in for the panel through a resize that leaves the window narrow', () => {
      const s = shopping('mouse', NARROW);
      s.open();
      s.press('Sell from bag');
      layOut(NARROW, 500);
      expect(s.settled()).toEqual(SWAPPED);
    });

    it('ends the shop and the window brought in for it as another window that does not fit opens', () => {
      const s = shopping('mouse', 700);
      s.open();
      s.press('Sell from bag');
      s.shell.hud.openWindow('quests');
      expect(s.settled()).toEqual({ panel: false, shop: false, character: false, tab: 'items', quests: true });
    });

    it('closes the window brought in on Escape, then the panel', () => {
      const s = shopping('finger');
      s.open();
      s.press('Sell from bag');
      s.escape();
      expect(s.settled()).toEqual(PANEL);
      s.escape();
      expect(s.settled()).toMatchObject({ panel: false, shop: false, character: false });
    });

    it('ends both as the player walks out of speaking distance, closing them with no sound', () => {
      const s = shopping('mouse', NARROW);
      const play = vi.spyOn(s.shell.sound, 'play');
      s.open();
      s.press('Sell from bag');
      s.deliver({ tag: 'correction', payload: { x: 30, z: 30 } });
      s.shell.session.runTick(performance.now());
      expect(s.settled()).toMatchObject({ panel: false, shop: false, character: false });
      expect(play.mock.calls.map(([cue]) => cue)).toEqual(['ui-open', 'ui-open']);
    });

    it('brings the panel back beside the window as the window widens, and closes the window as it narrows again', () => {
      const s = shopping('mouse', NARROW);
      s.open();
      s.press('Sell from bag');
      layOut(WIDE, 600);
      expect(s.settled()).toEqual({ ...SWAPPED, panel: true });
      layOut(NARROW, 600);
      expect(s.settled()).toEqual(PANEL);
      expect(s.panel.textContent).toContain('Sell from bag');
    });

    it('closes the Character window beside the panel as the window narrows, and opens it on its bag again as it widens', () => {
      const s = shopping('mouse', WIDE);
      s.open();
      layOut(NARROW, 600);
      expect(s.settled()).toEqual(PANEL);
      layOut(WIDE, 600);
      expect(s.settled()).toEqual({ ...SWAPPED, panel: true });
    });

    it('opens the Character window on its bag beside the panel in a wide window, and leaves it open as the shop closes', () => {
      const s = shopping('mouse', WIDE);
      s.open();
      expect(s.settled()).toEqual({ ...SWAPPED, panel: true });
      expect(s.panel.textContent).not.toContain('Sell from bag');
      closePanel();
      expect(s.settled()).toEqual({ ...SWAPPED, shop: false });
    });

    it("shows all a good does, and what it changes against what is worn, in the HUD's tip as the mouse rests on its row", () => {
      const s = shopping('mouse', WIDE);
      s.open();
      s.deliver({ tag: 'goods', payload: { carrierId: MERCUS, day: 3, goods: [itemMessage(item('dagger'))] } });
      s.panel.querySelector('[data-good="dagger-1"] button')!.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' }));
      const tip = container.querySelector('.hud-tip:not(.hidden)')?.textContent;
      expect(tip).toContain('Dagger');
      expect(tip).toContain('A swing every 0.8 s');
      expect(tip).toContain('Nothing worn · Main hand');
    });

    it('leaves the Character window closed beside the panel in a wide window once the player closes it', () => {
      const s = shopping('mouse', WIDE);
      s.open();
      container.querySelector<HTMLButtonElement>('button[aria-label="Close Character"]')!.click();
      expect(s.settled()).toMatchObject({ panel: true, shop: true, character: false });
    });

    it('shows the panel and closes a Character window already open as the shop opens in a narrow window', () => {
      const s = shopping('mouse', NARROW);
      s.shell.hud.openWindow('character');
      s.open();
      expect(s.settled()).toMatchObject({ panel: true, shop: true, character: false });
    });

    it.each([
      ["a master's panel and the Character window", 'fighterMaster', 'character', 1060],
      ["a master's panel and Talents", 'fighterMaster', 'talents', 1280],
      ["the board's panel and Talents", 'bountyBoard', 'talents', 1182],
    ] as const)('stands %s side by side, and lets them take turns in a window a pixel narrower, whichever opens first', (_label, service, windowId, wide) => {
      const s = shopping('mouse', wide);
      const carrier = 'npc:Meadow/carrier';
      s.deliver(entityFrame({ id: carrier, kind: 'npc', name: 'Carrier', x: 9, z: 10, service }));
      const both = () => ({ panel: s.settled().panel, window: s.shell.hud.isWindowOpen(windowId) });
      s.shell.session.pressEntity(carrier);
      s.shell.hud.openWindow(windowId);
      expect(both()).toEqual({ panel: true, window: true });
      layOut(wide - 1, 600);
      expect(both()).toEqual({ panel: true, window: false });
      s.shell.hud.openWindow(windowId);
      expect(both()).toEqual({ panel: false, window: true });
      s.shell.session.pressEntity(carrier);
      expect(both()).toEqual({ panel: true, window: false });
    });

    it.each([
      ['the smith', 'smith', 916],
      ['the chest', 'chest', 956],
    ] as const)('stands the Character window beside %s, or has it stand in while the panel stays open, as at the shop', (_label, service, wide) => {
      const s = shopping('mouse', wide);
      const carrier = `npc:Meadow/${service}`;
      s.deliver(entityFrame({ id: carrier, kind: 'npc', name: 'Carrier', x: 9, z: 10, service }));
      s.shell.session.pressEntity(carrier);
      expect(s.settled()).toEqual({ ...SWAPPED, panel: true });
      layOut(wide - 1, 600);
      expect(s.settled()).toEqual(PANEL);
      s.shell.hud.openWindow('character');
      expect(s.settled()).toEqual(SWAPPED);
      container.querySelector<HTMLButtonElement>('button[aria-label="Close Character"]')!.click();
      expect(s.settled()).toEqual(PANEL);
    });

    it('brings the bag in for the chest on a finger, and closes both as the player walks off', () => {
      const s = shopping('finger');
      const carrier = 'npc:Meadow/chest';
      s.deliver(entityFrame({ id: carrier, kind: 'npc', name: 'Chest', x: 9, z: 10, service: 'chest' }));
      s.shell.session.pressEntity(carrier);
      s.deliver({ tag: 'chest', payload: { carrierId: carrier, shelves: 1, items: [] } });
      expect(s.settled()).toMatchObject({ panel: true, character: false });
      s.press('Put in from bag');
      expect(s.settled()).toEqual(SWAPPED);
      s.deliver({ tag: 'correction', payload: { x: 30, z: 30 } });
      s.shell.session.runTick(performance.now());
      expect(s.settled()).toMatchObject({ panel: false, shop: false, character: false });
    });

    it('drags an item from the bag to a place in the chest, within it, and back, as the requests it asks for', () => {
      const s = shopping('mouse', 1200);
      const carrier = 'npc:Meadow/chest';
      const [cap, boots] = [item('cap'), item('boots')];
      s.deliver(entityFrame({ id: carrier, kind: 'npc', name: 'Chest', x: 9, z: 10, service: 'chest' }));
      s.shell.session.pressEntity(carrier);
      const lies = (items: [number, ItemInstance][]) =>
        s.deliver({
          tag: 'chest',
          payload: { carrierId: carrier, shelves: 1, items: items.map(([place, held]) => ({ shelf: 0, place, item: itemMessage(held) })) },
        });
      lies([[0, boots]]);
      const drag = (itemId: string, onto: string): void => {
        const point = (node: EventTarget, type: string, at: number): boolean =>
          node.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, pointerType: 'mouse', button: 0, clientX: at, clientY: at }));
        point(container.querySelector(`[data-item="${itemId}"]`)!, 'pointerdown', 10);
        const under = vi.spyOn(document, 'elementFromPoint').mockReturnValue(container.querySelector(onto));
        point(document.body, 'pointermove', 60);
        point(document.body, 'pointerup', 60);
        under.mockRestore();
      };
      drag('cap-1', '[data-chest="5"]');
      s.deliver(inventoryFrame(carrying({ coins: 100 })));
      lies([
        [0, boots],
        [5, cap],
      ]);
      drag('cap-1', '[data-chest="0"]');
      lies([
        [0, cap],
        [5, boots],
      ]);
      drag('boots-1', '[data-place="7"]');
      expect(s.sent().filter(({ tag }) => tag === 'putInChest' || tag === 'takeFromChest')).toEqual([
        { tag: 'putInChest', payload: { carrierId: carrier, itemId: 'cap-1', shelf: 0, place: 5 } },
        { tag: 'putInChest', payload: { carrierId: carrier, itemId: 'cap-1', shelf: 0, place: 0 } },
        { tag: 'takeFromChest', payload: { carrierId: carrier, itemId: 'boots-1', place: 7 } },
      ]);
    });

    it('puts an item in on a double click onto the shelf shown, or the last one owned while the next is offered', () => {
      const s = shopping('mouse', 1200);
      const carrier = 'npc:Meadow/chest';
      s.deliver(entityFrame({ id: carrier, kind: 'npc', name: 'Chest', x: 9, z: 10, service: 'chest' }));
      s.shell.session.pressEntity(carrier);
      s.deliver({ tag: 'chest', payload: { carrierId: carrier, shelves: 2, items: [] } });
      s.deliver(inventoryFrame(carrying({ coins: 100, bag: [item('cap'), item('boots'), item('gloves')] })));
      const putOn = (label: string, itemId: string): void => {
        s.press(label);
        const node = container.querySelector(`[data-item="${itemId}"]`)!;
        node.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 1, pointerType: 'mouse', button: 0 }));
        node.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1, pointerType: 'mouse' }));
        node.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, detail: 2 }));
      };
      putOn('Shelf 1', 'cap-1');
      putOn('Shelf 2', 'boots-1');
      putOn('+ Shelf', 'gloves-1');
      expect(s.sent().flatMap(({ tag, payload }) => (tag === 'putInChest' ? [payload] : []))).toEqual([
        { carrierId: carrier, itemId: 'cap-1', shelf: 0 },
        { carrierId: carrier, itemId: 'boots-1', shelf: 1 },
        { carrierId: carrier, itemId: 'gloves-1', shelf: 1 },
      ]);
    });

    it('keeps the shop open beside a window that fits where the Character window does not', () => {
      const s = shopping('mouse', NARROW);
      s.open();
      s.shell.hud.openWindow('players');
      expect([s.settled(), s.shell.hud.isWindowOpen('players')]).toEqual([PANEL, true]);
      s.press('Sell from bag');
      expect([s.settled(), s.shell.hud.isWindowOpen('players')]).toEqual([SWAPPED, true]);
      container.querySelector<HTMLButtonElement>('button[aria-label="Close Character"]')!.click();
      expect([s.settled(), s.shell.hud.isWindowOpen('players')]).toEqual([PANEL, true]);
    });
  });

  it('names who drags the fallen player under their own frame while the hold lasts', () => {
    const p = playing();
    const bar = container.querySelector('.hud-unit--self .hud-timed')!;
    p.deliver({ tag: 'condition', payload: { entityId: 'self', condition: 'fallen' } });
    p.deliver({ tag: 'held', payload: { targetId: 'self', holderId: 'bren', taken: true } });
    expect(bar.classList.contains('hidden')).toBe(false);
    expect(bar.getAttribute('aria-label')).toBe('Dragged by Bren');
    p.deliver({ tag: 'held', payload: { targetId: 'self' } });
    expect(bar.classList.contains('hidden')).toBe(true);
  });

  it('shows a fallen player the notice, and wakes them once they confirm giving up', () => {
    const p = playing();
    const notice = container.querySelector('.fallen-notice')!;
    expect(notice.classList.contains('hidden')).toBe(true);

    p.deliver({ tag: 'condition', payload: { entityId: 'self', condition: 'fallen' } });
    expect(notice.classList.contains('hidden')).toBe(false);
    p.press('Give up');
    expect(p.tags()).toEqual([]);
    p.press('Wake there');
    expect(p.sent()).toEqual([{ tag: 'wake', payload: {} }]);
  });

  describe('the loading cover', () => {
    const TUNIC: ItemPiece[] = [{ slot: 'chest', baseId: 'tunic', tier: 1 }];

    /** A body as the pack's, a region skinned to a bone, so it has a skeleton to dress; a worn piece is one too. */
    function skinnedModel(): THREE.Object3D {
      const root = new THREE.Object3D();
      const hips = Object.assign(new THREE.Bone(), { name: 'hips' });
      const geometry = new THREE.BoxGeometry(0.4, 0.7, 0.3);
      const count = geometry.getAttribute('position').count;
      geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(Array<number>(count * 4).fill(0), 4));
      geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(Array.from({ length: count }, () => [1, 0, 0, 0]).flat(), 4));
      const mesh = Object.assign(new THREE.SkinnedMesh(geometry, new THREE.MeshStandardMaterial()), { name: 'Torso' });
      root.add(hips, mesh);
      root.updateMatrixWorld(true);
      mesh.bind(new THREE.Skeleton([hips]));
      return root;
    }

    /** Runs one of the shell's frames. */
    function frame(shell: AppShell): void {
      (shell as unknown as { onFrame(timestamp: number): void }).onFrame(performance.now());
    }

    /** Every dreamer drawn in a body with a skeleton, and every worn piece's load held until the answer lets it come and the shell's frames dress what wears it. */
    function slowWardrobe() {
      vi.spyOn(HttpModelAssets.prototype, 'character').mockImplementation(() => skinnedModel());
      let release!: () => void;
      vi.spyOn(HttpModelAssets.prototype, 'wear').mockReturnValue(new Promise((resolve) => (release = () => resolve(skinnedModel()))));
      return async (shell: AppShell): Promise<void> => {
        release();
        await new Promise((resolve) => setTimeout(resolve, 0));
        for (let count = 0; count < 10; count++) frame(shell);
      };
    }

    function door(p: ReturnType<typeof playing>, self: Partial<EntityMessage>): void {
      p.deliver(enterSpaceFrame('inn'));
      p.deliver(sectorFrame(outdoorSector('Meadow', { x: 0, z: 0 })));
      p.deliver(entityFrame(self));
    }

    const cover = (): HTMLElement => container.querySelector<HTMLElement>('.loading-cover')!;
    const covering = (): boolean => cover().closest('.hidden') === null;

    it('hides an entry until the outfit is drawn, holding the world and the chat, and keeps the windows', async () => {
      const arrive = slowWardrobe();
      const p = playing();
      const pointer = onCanvas(p);
      p.shell.hud.openWindow('character');
      p.shell.hud.openChat();
      p.shell.hud.chatInput.value = 'hello';
      expect(covering()).toBe(false);

      door(p, { outfit: TUNIC });
      expect([covering(), document.activeElement, p.shell.hud.root.inert]).toEqual([true, cover(), true]);

      const ground = p.shell.pagePointOfGround({ x: 12, z: 10 })!;
      p.canvas.dispatchEvent(pointer('pointerdown', ground, { pointerType: 'mouse' }));
      window.dispatchEvent(pointer('pointerup', ground, { pointerType: 'mouse' }));
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', code: 'KeyR' }));
      document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      expect([p.shell.session.predictor.walk, p.shell.session.walking, p.sent()]).toEqual([undefined, false, []]);

      await arrive(p.shell);

      // The frames report the player standing where they were placed: nothing pressed or typed under the cover went out.
      expect([covering(), p.shell.hud.root.inert, p.sent()]).toEqual([
        false,
        false,
        [{ tag: 'move', payload: { x: 10, z: 10, facing: 0, gait: 'jog', placementRevision: 0 } }],
      ]);
      expect([p.shell.hud.isWindowOpen('character'), p.shell.hud.chatOpen, p.shell.hud.chatInput.value]).toEqual([true, true, 'hello']);
      expect(document.activeElement).toBe(p.shell.hud.chatInput);

      // A piece put on in play pops in as anyone's does.
      p.deliver({ tag: 'outfit', payload: { entityId: 'self', outfit: [{ slot: 'head', baseId: 'cap', tier: 1 }, ...TUNIC] } });
      p.shell.render();
      expect(covering()).toBe(false);
    });

    it('opens the game menu over the cover on Escape, leaving what it hides as it is', () => {
      slowWardrobe();
      const p = playing();
      p.shell.hud.openWindow('character');
      p.shell.hud.openChat();
      door(p, { outfit: TUNIC });

      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      expect([p.shell.controller.presentedOverlay, p.shell.hud.chatOpen, p.shell.hud.isWindowOpen('character')]).toEqual([{ kind: 'gameMenu' }, true, true]);
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      expect([p.shell.controller.presentedOverlay, covering(), p.shell.hud.chatOpen]).toEqual([undefined, true, true]);
    });

    it('rises in the first frame after the models are warm for a body placed before them, as a resume places it', async () => {
      const arrive = slowWardrobe();
      const character = vi.spyOn(HttpModelAssets.prototype, 'character').mockReturnValue(undefined);
      vi.spyOn(HttpModelAssets.prototype, 'prewarm').mockResolvedValue();
      const p = playing(undefined, { outfit: TUNIC });
      expect(covering()).toBe(false);

      character.mockImplementation(() => skinnedModel());
      await p.shell.scene!.prewarm();
      frame(p.shell);

      expect([covering(), p.shell.hud.root.inert]).toEqual([true, true]);
      await arrive(p.shell);
      expect(covering()).toBe(false);
    });

    it('says the world is loading once it has stood a moment, and after 3 s offers to load again what is still loading', () => {
      let clock = 1000;
      vi.spyOn(performance, 'now').mockImplementation(() => clock);
      slowWardrobe();
      const retry = vi.spyOn(HttpModelAssets.prototype, 'retry').mockImplementation(() => {});
      const p = playing();
      door(p, { outfit: TUNIC });
      const shown = (): boolean[] =>
        ['.loading-cover__card', '.loading-cover__card .form-actions'].map((each) => container.querySelector(each)!.closest('.hidden') === null);
      const after = (ms: number): boolean[] => {
        clock += ms;
        frame(p.shell);
        return shown();
      };

      expect([after(499), after(1), after(2499), after(1)]).toEqual([
        [false, false],
        [true, false],
        [true, false],
        [true, true],
      ]);

      p.press('Try Again');
      expect(retry).toHaveBeenCalledWith(['WearTunicT1']);
    });

    it('says the world is loading at once on the first entry, which takes over from the loading notice', () => {
      slowWardrobe();
      playing(undefined, { outfit: TUNIC });
      expect(container.querySelector('.loading-cover__card')!.closest('.hidden')).toBe(null);
    });

    it('hides an entry until what stands round the player is drawn, and plays no sound of the world before it opens', () => {
      const drawn = vi.spyOn(WorldScene.prototype, 'surroundingsDrawn').mockReturnValue(false);
      const setLive = vi.spyOn(SoundEngine.prototype, 'setLive');
      const p = playing();
      expect([covering(), setLive.mock.calls]).toEqual([true, []]);

      drawn.mockReturnValue(true);
      frame(p.shell);
      expect([covering(), setLive.mock.calls]).toEqual([false, [[true]]]);
    });

    it('lets go of a press held as it rises, and a right press under it changes nothing', () => {
      slowWardrobe();
      const p = playing();
      const pointer = onCanvas(p);
      const ground = p.shell.pagePointOfGround({ x: 12, z: 10 })!;
      p.canvas.dispatchEvent(pointer('pointerdown', ground, { pointerType: 'mouse', buttons: 1 }));
      expect(p.shell.session.groundPressHeld).toBe(true);

      door(p, { outfit: TUNIC });
      expect(p.shell.session.groundPressHeld).toBe(false);
      p.deliver(entityFrame({ id: 'bren', name: 'Bren', x: 11, z: 10 }));
      p.shell.session.selectEntity('bren');
      const before = p.sent().length;
      p.canvas.dispatchEvent(pointer('pointerdown', ground, { button: 2, buttons: 2, pointerType: 'mouse' }));
      window.dispatchEvent(pointer('pointerup', ground, { button: 2, pointerType: 'mouse' }));

      expect([p.shell.session.target, p.sent().slice(before)]).toEqual(['bren', []]);
    });

    it('leaves the keyboard off the chat as it lowers under the game menu, so Enter sends no draft', async () => {
      const arrive = slowWardrobe();
      const p = playing();
      p.shell.hud.openChat();
      p.shell.hud.chatInput.value = 'hello';
      door(p, { outfit: TUNIC });
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

      await arrive(p.shell);
      expect([covering(), p.shell.controller.presentedOverlay]).toEqual([false, { kind: 'gameMenu' }]);
      expect(document.activeElement).not.toBe(p.shell.hud.chatInput);
      document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));

      expect(p.sent().filter(({ tag }) => tag !== 'move')).toEqual([]);
    });

    it('gives the keyboard back to the chat as it lowers once the game menu opened over it is closed again', async () => {
      const arrive = slowWardrobe();
      const p = playing();
      p.shell.hud.openChat();
      p.shell.hud.chatInput.value = 'hello';
      door(p, { outfit: TUNIC });
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      expect([p.shell.controller.presentedOverlay, covering()]).toEqual([undefined, true]);

      await arrive(p.shell);

      expect([covering(), document.activeElement]).toEqual([false, p.shell.hud.chatInput]);
    });

    it('mutes nothing on Shift+M under the cover, and mutes once it lowers', async () => {
      const arrive = slowWardrobe();
      const p = playing();
      // An earlier test may have left the stored settings muted, so this shell's own settings, against where they started, say whether it heard the press.
      const muted = (): boolean => (p.shell as unknown as { soundSettings: { muted: boolean } }).soundSettings.muted;
      const pressShiftM = (): boolean =>
        document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'M', code: 'KeyM', shiftKey: true, bubbles: true, cancelable: true }));
      const before = muted();
      door(p, { outfit: TUNIC });
      expect(covering()).toBe(true);
      pressShiftM();
      expect(muted()).toBe(before);

      await arrive(p.shell);
      expect(covering()).toBe(false);
      pressShiftM();
      expect(muted()).toBe(!before);
    });

    it('leaves the keyboard off the chat as it lowers behind the card asking an upright phone to turn, so Enter sends no draft', async () => {
      const arrive = slowWardrobe();
      const p = playing();
      p.shell.hud.openChat();
      p.shell.hud.chatInput.value = 'hello';
      door(p, { outfit: TUNIC });
      Object.defineProperty(window.navigator, 'maxTouchPoints', { value: 1, configurable: true });
      const { innerWidth, innerHeight } = window;
      layOut(390, 844);
      try {
        expect([p.shell.notices.standing, p.shell.controller.presentedOverlay, covering()]).toEqual([true, undefined, true]);

        await arrive(p.shell);
        expect(covering()).toBe(false);
        expect(document.activeElement).not.toBe(p.shell.hud.chatInput);
        // No key behind the card reaches the world either: Enter opens no chat to send the draft from, and R does not switch Walk.
        // On the page, as a browser drops the focus of a hidden cover there.
        for (const key of ['Enter', 'Enter', 'r'])
          document.body.dispatchEvent(new KeyboardEvent('keydown', { key, code: key === 'r' ? 'KeyR' : 'Enter', bubbles: true }));
        expect([document.activeElement === p.shell.hud.chatInput, p.shell.session.walking]).toEqual([false, false]);
        expect(p.sent().filter(({ tag }) => tag !== 'move')).toEqual([]);
      } finally {
        Object.defineProperty(window.navigator, 'maxTouchPoints', { value: 0, configurable: true });
        layOut(innerWidth, innerHeight);
      }

      // Turned sideways, the card goes and the keys reach the world again: Enter opens the chat with its draft, and sends it.
      expect(p.shell.notices.standing).toBe(false);
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      expect(document.activeElement).toBe(p.shell.hud.chatInput);
      p.shell.hud.chatInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      expect(p.sent()).toContainEqual({ tag: 'clientSay', payload: { text: 'hello', kind: 'say' } });
    });

    it("holds the world's keys while the models load, as a resume places the player before they are warm", async () => {
      let warm!: () => void;
      vi.spyOn(HttpModelAssets.prototype, 'prewarm').mockReturnValue(new Promise((resolve) => (warm = resolve)));
      const p = playing();
      const warming = p.shell.scene!.prewarm();
      // The shell's frames hide and show the HUD as the models start and finish warming, with nothing else to repaint for.
      frame(p.shell);

      // No key reaches the HUD behind the loading notice either, since it does not show.
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', code: 'KeyR' }));
      expect([p.shell.session.walking, p.shell.hud.root.classList.contains('hidden')]).toEqual([false, true]);

      warm();
      await warming;
      frame(p.shell);
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', code: 'KeyR' }));
      expect([p.shell.session.walking, p.shell.hud.root.classList.contains('hidden')]).toEqual([true, false]);
    });

    it('shows no cover for an entry whose outfit is drawn already', async () => {
      const arrive = slowWardrobe();
      const p = playing(undefined, { outfit: TUNIC });
      expect(covering()).toBe(true);
      await arrive(p.shell);
      expect(covering()).toBe(false);

      door(p, { outfit: TUNIC });

      expect([covering(), p.shell.hud.root.inert]).toEqual([false, false]);
    });
  });

  describe('a quest shared with the player', () => {
    const offered: SomnioMessage = { tag: 'questOffer', payload: { offerId: 7, fromName: 'Bren', questId: 'restless-graves' } };
    const prompt = (): HTMLElement => container.querySelector('.quest-offer-prompt')!;
    const shown = (): boolean => !prompt().classList.contains('hidden');
    const take = (): HTMLButtonElement => [...prompt().querySelectorAll('button')].find((node) => node.textContent === 'Take the quest')!;

    it('names who shares it, the quest with what it asks and pays and where it is turned in, and takes it by its offer', () => {
      const p = playing();
      expect(shown()).toBe(false);
      p.deliver(offered);
      expect(shown()).toBe(true);
      expect([...prompt().querySelectorAll('h1, p')].filter((node) => !node.matches('.hidden, .quest-story p')).map(readOut)).toEqual([
        'Bren shares a quest',
        'Restless Graves',
        'Drive off 4 Skeletons in the Graveyard.',
        `Reward: 60c, ${experienceOf('restless-graves')}`,
        'Turn it in to Memor.',
        '30 s to answer',
      ]);
      expect(take().disabled).toBe(false);
      p.press('Take the quest');
      expect(p.sent()).toEqual([{ tag: 'answerQuestOffer', payload: { offerId: 7, take: true } }]);
      expect(shown()).toBe(false);
    });

    it("tells a quest's story to the player by name in what scrolls, and what it asks and pays under that, and a bounty's all in what scrolls", () => {
      const p = playing();
      const parts = (): string[] =>
        ['.quest-offer-prompt__quest', '.quest-offer-prompt__body', '.quest-offer-prompt__asks'].map((part) => readOut(prompt().querySelector(part)));
      p.deliver({ tag: 'questOffer', payload: { offerId: 7, fromName: 'Bren', questId: 'half-remembered' } });
      const name = p.shell.controller.selfDisplayName;
      expect(name).not.toBe('');
      expect(parts()).toEqual([
        'Half-Remembered',
        questStory('half-remembered', 'story', 'en', name).replace('\n\n', ''),
        expect.stringMatching(/^Stand at the dry well.*Reward: 80c.*Turn it in to Pomaria\.$/),
      ]);
      const bounty: Bounty = { day: 3, land: 'EdariaArena', monsterKind: 'ghost', objective: 'driveOff', count: 6, reward: { coins: 72 } };
      p.deliver({ tag: 'quests', payload: { active: [], done: [], bounties: [bounty] } });
      p.deliver({ tag: 'questOffer', payload: { offerId: 8, fromName: 'Bren', questId: bountyIdOf(bounty), definition: bounty } });
      expect(parts()).toEqual(['Bounty: Arena', expect.stringMatching(/^Drive off 6 Ghosts.*Turn it in at the bounty board\.$/), '']);
    });

    it("says a quest that pays a set piece pays a piece of gear without a role, and a piece of the player's role's set once they have one", () => {
      const p = playing();
      const reward = (): string => readOut(prompt().querySelector('.quest-reward'));
      p.deliver({ tag: 'questOffer', payload: { offerId: 7, fromName: 'Bren', questId: 'into-the-crypt' } });
      expect(reward()).toBe('Reward: 250c, 810 experience, a piece of gear');
      p.deliver(progressionFrame('healer'));
      expect(reward()).toBe("Reward: 250c, 810 experience, a piece of your role's set");
    });

    it('answers only the offer a button was shown for, so one replaced as it is pressed answers nothing', () => {
      const p = playing();
      p.deliver(offered);
      const pressed = take();
      p.deliver({ tag: 'questOffer', payload: { offerId: 8, fromName: 'Cara', questId: 'restless-graves' } });
      pressed.click();
      expect(p.sent()).toEqual([]);
      p.press('Take the quest');
      expect(p.sent()).toEqual([{ tag: 'answerQuestOffer', payload: { offerId: 8, take: true } }]);
    });

    it('stands under the target frame in the HUD, with the quest line and the banner under it', () => {
      playing();
      const column = prompt().parentElement!;
      expect(column.matches('.hud > .hud-under-target')).toBe(true);
      expect([...column.children]).toEqual([prompt(), container.querySelector('.hud-quest-line'), container.querySelector('.hud-quest-banner')]);
    });

    it('stands over a carrier panel, which the HUD holds as one of its own parts, painting it in its colors', () => {
      playing();
      const panel = container.querySelector<HTMLElement>('.service-panel')!;
      // The column's z-index lifts it over the panel only while both stand in the HUD's stacking context.
      expect(panel.matches('.hud > .service-panel')).toBe(true);
      // The panel takes the HUD's colors from it, among them the markers' gray its met lines are struck through in.
      expect(panel.parentElement!.style.getPropertyValue('--hud-quest-gray')).toBe('#b8b8b8');
    });

    const held = QUEST_IDS.filter((questId) => questId !== 'restless-graves')
      .slice(0, SOMNIO_PROTOCOL_CONSTANTS.maxActiveQuests)
      .map((questId) => ({ questId, progress: questOf(questId).objectives.map(() => 0) }));

    it('grays out taking it, saying why, while the quest log is full', () => {
      const p = playing();
      p.deliver({ tag: 'quests', payload: { active: held, done: [], bounties: [] } });
      p.deliver(offered);
      expect([take().disabled, prompt().textContent]).toEqual([true, expect.stringContaining('Your quest log is full. Give up a quest to take this one.')]);
      p.press('Not now');
      expect(p.sent()).toEqual([{ tag: 'answerQuestOffer', payload: { offerId: 7, take: false } }]);
    });

    it('lets the offer shown be taken once the quest log has room again', () => {
      const p = playing();
      p.deliver({ tag: 'quests', payload: { active: held, done: [], bounties: [] } });
      p.deliver(offered);
      const shownTake = take();
      p.deliver({ tag: 'quests', payload: { active: held.slice(1), done: [], bounties: [] } });
      expect(take()).toBe(shownTake);
      expect([take().disabled, prompt().querySelector('.form-error')!.classList.contains('hidden')]).toEqual([false, true]);
    });

    it("says where a shared bounty is turned in: its land's keeper, or the bounty board while its land has none", () => {
      const p = playing();
      const arena: Bounty = { day: 3, land: 'EdariaArena', monsterKind: 'ghost', objective: 'driveOff', count: 6, reward: { coins: 72 } };
      const barrow: Bounty = { ...arena, land: 'Barrow' };
      const turnIn = (): string | null | undefined => [...prompt().querySelectorAll('p')].find((node) => node.textContent.startsWith('Turn'))?.textContent;
      p.deliver({ tag: 'quests', payload: { active: [], done: [], bounties: [arena, barrow] } });
      p.deliver({ tag: 'questOffer', payload: { offerId: 7, fromName: 'Bren', questId: bountyIdOf(barrow), definition: barrow } });
      expect(turnIn()).toBe('Turn the bounty in to Memor.');
      p.deliver({ tag: 'questOffer', payload: { offerId: 8, fromName: 'Bren', questId: bountyIdOf(arena), definition: arena } });
      expect(turnIn()).toBe('Turn it in at the bounty board.');
    });

    it("names which of the player's own bounties a shared one takes the place of, and grays out taking it, saying why, once none is left", () => {
      const p = playing();
      const shared: Bounty = { day: 3, land: 'EdariaArena', monsterKind: 'ghost', objective: 'driveOff', count: 6, reward: { coins: 72 } };
      const own = ['NorthWood', 'Hive', 'Graveyard'].map((land): Bounty => ({ ...shared, monsterKind: 'wolf', land }));
      const holding = (count: number, bounties = own): SomnioMessage => ({
        tag: 'quests',
        payload: {
          active: own.slice(0, count).map((bounty) => ({ questId: bountyIdOf(bounty), progress: [0], definition: bounty })),
          done: [],
          bounties,
        },
      });
      p.deliver(holding(2));
      p.deliver({ tag: 'questOffer', payload: { offerId: 7, fromName: 'Bren', questId: bountyIdOf(shared), definition: shared } });
      const shownTake = take();
      const refusal = (): HTMLElement => prompt().querySelector('.form-error')!;
      /** The lines that show under what the quest asks and pays, but for the seconds left. */
      const notes = (): string[] =>
        [...prompt().children].filter((node) => node.matches('p:is(.form-note, .form-error):not(.hidden)')).map((node) => node.textContent);
      expect([shownTake.disabled, notes()]).toEqual([false, ['It replaces "Bounty: Graveyard" today.']]);
      p.deliver(holding(3));
      expect(take()).toBe(shownTake);
      expect([take().classList.contains('hidden'), take().disabled, notes()]).toEqual([false, true, ['You have already taken your three bounties for today.']]);
      p.deliver(holding(2));
      expect(take()).toBe(shownTake);
      expect([take().disabled, refusal().classList.contains('hidden')]).toEqual([false, true]);
      p.deliver(holding(2, [own[0]!, own[1]!, shared]));
      expect([take().disabled, notes()]).toEqual([false, []]);
    });

    it('takes away taking a shared bounty, with no line, while the player holds it or once they have turned it in, and gives it back once one held is given up', () => {
      const p = playing();
      const shared: Bounty = { day: 3, land: 'EdariaArena', monsterKind: 'ghost', objective: 'driveOff', count: 6, reward: { coins: 72 } };
      const other: Bounty = { ...shared, monsterKind: 'wolf', land: 'NorthWood' };
      const holding = (active: Bounty[], done: Bounty[] = []): SomnioMessage => ({
        tag: 'quests',
        payload: {
          active: active.map((bounty) => ({ questId: bountyIdOf(bounty), progress: [0], definition: bounty })),
          done: done.map(bountyIdOf),
          bounties: [shared],
        },
      });
      const refusal = (): HTMLElement => prompt().querySelector('.form-error')!;
      const notNow = (): HTMLButtonElement => [...prompt().querySelectorAll('button')].find((node) => node.textContent === 'Not now')!;
      const shown = (): boolean[] => [prompt().classList.contains('hidden'), notNow().classList.contains('hidden'), take().classList.contains('hidden')];
      p.deliver(holding([other]));
      p.deliver({ tag: 'questOffer', payload: { offerId: 7, fromName: 'Bren', questId: bountyIdOf(shared), definition: shared } });
      const shownTake = take();
      expect(shown()).toEqual([false, false, false]);
      p.deliver(holding([other, shared, { ...other, monsterKind: 'boar' }]));
      expect([...shown(), refusal().classList.contains('hidden')]).toEqual([false, false, true, true]);
      p.deliver(holding([other]));
      expect(take()).toBe(shownTake);
      expect([...shown(), take().disabled]).toEqual([false, false, false, false]);
      p.deliver(holding([other], [shared]));
      expect([...shown(), refusal().classList.contains('hidden')]).toEqual([false, false, true, true]);
      p.press('Not now');
      expect(p.sent()).toEqual([{ tag: 'answerQuestOffer', payload: { offerId: 7, take: false } }]);
    });

    it('counts its seconds down frame by frame and goes once they run out, and goes at a new space', () => {
      let clock = 1000;
      vi.spyOn(performance, 'now').mockImplementation(() => clock);
      const p = playing();
      const frame = (): void => (p.shell as unknown as { onFrame(timestamp: number): void }).onFrame(clock);
      p.deliver(offered);
      clock += 1001;
      frame();
      expect(prompt().textContent).toContain('29 s to answer');
      clock = 1000 + QUEST_OFFER_SECONDS * 1000;
      frame();
      expect(shown()).toBe(false);

      p.deliver(offered);
      expect(shown()).toBe(true);
      p.deliver(enterSpaceFrame('Hall'));
      p.deliver(entityFrame());
      expect(shown()).toBe(false);
    });
  });
});
