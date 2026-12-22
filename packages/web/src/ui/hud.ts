import {
  MASTER_NAMES,
  SPEC_GRANTS,
  calendarFromWorldSeconds,
  clamp,
  heldQuest,
  hourOfDay,
  barOf,
  levelStats,
  pointsLeft,
  roleTreePoints,
  specTreePoints,
  sunIsUp,
} from '@somnio/core';
import type { AbilityId, AttackRefusal, Bar, Bounty, EngageAction, Inventory, People, QuestLog, QuestOrBountyId, TalentId } from '@somnio/core';
import { RARITIES } from '@somnio/protocol';
import type { Energy, EquipSlot, ProgressionMessage, Role, Spec } from '@somnio/protocol';
import type { AbilitySlotState, ChatLine, PathTaken, QuestNews, ShadeState } from '@/client';
import { abilityName, t } from '@/i18n';
import type { CatalogLocale, CatalogTables } from '@/i18n';
import { DREAM_COLOR, MOONLIGHT, RAISE_COLOR, TELEGRAPH_COLOR } from '@/scene/combatEffects';
import { RARITY_COLORS } from '@/scene/lootMarkers';
import { QUEST_MARKER_GOLD, QUEST_MARKER_GRAY } from '@/scene/questMarkers';
import { cssColor } from '@/scene/overlayArt';
import { ROPE_COLOR } from '@/scene/ropes';
import type { PageRect, PortraitSlot } from '@/scene/portraits';
import { BarPlacer } from './barPlacer';
import { AbilitySlot, BalanceMeter, GazeLockButton, LevelBar, PoolGlobe, SlotOneButton, emptySlot, nextTargetButton, pickupButton, walkButton } from './belt';
import { ChatPane } from './chatPane';
import { EmoteGrid } from './emoteWheel';
import type { EmoteChoice, EmotePlace } from './emoteWheel';
import { element, iconButton, isHidden, prefersReducedMotion, setHidden } from './dom';
import { HUD_ICONS, glyph } from './hudIcons';
import type { HUDGlyph } from './hudIcons';
import { HUDTooltip, setTip } from './hudTooltip';
import { CharacterWindow } from './characterWindow';
import type { CharacterTab } from './characterWindow';
import { HUDWindow, PlayersList } from './hudWindows';
import type { PlayersSelection } from './hudWindows';
import { QuestFeedback } from './questFeedback';
import { QuestLogList } from './questLog';
import { itemTitle } from './itemText';
import { acceptedSaid, objectiveCount, questTitle, returnLine, turnInSaid } from './questText';
import { QuestTracker } from './questTracker';
import { pathName, pointsToSpendLine, roleName } from './talentText';
import { TalentWindow } from './talentWindow';
import type { TalentWindowState } from './talentWindow';
import type { TrackedQuest } from './questTracker';
import { CastBar, OwnFrame, ShadeFrame, TargetFrame, channelTiming } from './unitFrames';
import type { FramedEntity, OwnFrameState } from './unitFrames';

/**
 * The in-game HUD, DOM over the WebGL canvas so `agent-browser snapshot` and assistive technology
 * see it. On a mouse: the player's own frame top left and the target's top center, the world clock
 * top right, the belt at the bottom center (the Health and Spirit globes, the Balance arc, slot 1,
 * five slots for the places of the bar in use, Walk, and the level bar), the menu beside the Spirit
 * globe, the quests held under the clock, and the chat bottom left.
 * On a finger: one strip of frames along the top with the clock and ≡, the quests held under it,
 * slot 1 and the ability slots in an arc under the right thumb, Balance and the level bar at the
 * bottom, left of center, and the chat behind an icon bottom left. Under the target frame, a line
 * says each count of a quest that moves, and a banner each quest taken on, done, or turned in, and
 * each level risen.
 *
 * The menu opens windows. A mouse may keep several open, the newest on top, and a finger one at a time.
 * A finger's sheet also opens the Emotes window, which a mouse reaches on its wheel instead.
 */

export interface HUDCallbacks {
  /** `false` when the line was not taken, which keeps it in the chat's field. */
  onSubmitChat: (text: string) => boolean;
  onChatFocusChange: (focused: boolean) => void;
  onTellPurse: () => void;
  onEquip: (itemId: string, slot?: EquipSlot) => void;
  onUnequip: (slot: EquipSlot) => void;
  onMoveItem: (itemId: string, place: number) => void;
  onDropItem: (itemId: string, at?: { clientX: number; clientY: number }) => void;
  onSell: (itemId: string) => void;
  /** An item in the Character window, or an ability on the bar, refused where the player put it. */
  onRefused: () => void;
  onToggleWalk: () => void;
  onToggleGazeLock: () => void;
  /** A tap on a finger's next-target orb. */
  onNextTarget: () => void;
  /** A tap on a finger's pickup orb. */
  onPickUp: () => void;
  onToggleEngage: () => void;
  onUseAbility: (abilityId: AbilityId) => void;
  /** A talent's next rank asked for in the Talents window. */
  onSpendTalent: (talentId: TalentId) => void;
  /** The bar's five places, as the player put an ability on a slot, moved it, or cleared it. */
  onSetBar: (places: Bar) => void;
  /** A press on a dreamer's name in the Players window. */
  onPressPlayer: (name: string) => void;
  /** A press on the player's own frame, or their own name in the Players window. */
  onPressOwnFrame: () => void;
  onClearTarget: () => void;
  /** A press on Share quest beside a quest in the Quest log. */
  onShareQuest: (questId: QuestOrBountyId) => void;
  /** A press on Give up beside a quest in the Quest log. */
  onAbandonQuest: (questId: QuestOrBountyId) => void;
  /** The menu's Settings, which is the game menu. */
  onOpenSettings: () => void;
  /** A tap on a choice in a finger's Emotes window. */
  onEmote: (choice: EmoteChoice) => void;
  /** A window opened, after the HUD shows it, so the shell decides what that does to a carrier's panel. */
  onWindowOpened: (id: HUDWindowId) => void;
  /** A window closed, after the HUD hides it. */
  onWindowClosed: (id: HUDWindowId) => void;
  /** A window the player opened or closed themselves, after `onWindowOpened` or `onWindowClosed`. Never one only brought forward. */
  onPlayerToggledWindow: (id: HUDWindowId, open: boolean) => void;
  /** Reports whether the pointer rests on the HUD, so a wheel there scrolls rather than zooms. */
  onHoverChange: (hovering: boolean) => void;
  /** The name of a carrier, by its id, that a done quest is turned in at, asked on each render. */
  carrierName: (carrierId: string) => string;
}

export interface HUDOptions {
  tables: CatalogTables;
  locale: CatalogLocale;
  /** A finger's layout rather than a mouse's. */
  coarse: boolean;
  /** The clock the chat's fading, the cooldowns, and the effects' seconds are timed on. */
  now?: () => number;
  /** The time now in epoch milliseconds, which a bounty's time left before the board turns is counted from. */
  wallNow?: () => number;
  /** Ends the parts' page-wide listeners and timers when it aborts. */
  signal: AbortSignal;
}

export type HUDWindowId = 'players' | 'character' | 'talents' | 'quests' | 'emotes';

/**
 * The keys that open and close each window a key opens, the first named in its menu button's tip:
 * the Character window on Diablo's C and I, the Players window on O, Talents on N, and the Quest log
 * on L. The Emotes window has none, since only a finger's sheet opens it.
 */
export const WINDOW_KEYS: Readonly<Record<Exclude<HUDWindowId, 'emotes'>, readonly [string, ...string[]]>> = {
  players: ['o'],
  character: ['c', 'i'],
  talents: ['n'],
  quests: ['l'],
};

/** Where the world clock stands and where the player stands in it, for the plate at the top right. */
export interface HUDClock {
  worldSeconds: number | undefined;
  place: string | undefined;
}

/**
 * The thumb's corner box, in px, and where a finger's slots lie in it: slot 1, then 2 to 6 on an arc
 * round it, Walk at the arc's end, and the gaze lock beyond Walk, a little higher. The next-target orb
 * stands over the lock and the pickup orb over Walk, each higher by one 52 px orb (`hud.css`) and
 * about the arc's 9 px gap.
 */
const THUMB = {
  width: 388,
  height: 230,
  act: { x: 350, y: 192 },
  walk: { x: 146, y: 204 },
  lock: { x: 58, y: 178 },
  nextTarget: { x: 58, y: 117 },
  pickup: { x: 146, y: 143 },
  radius: 145,
  firstDegrees: 92,
  stepDegrees: 22.5,
} as const;

/** The keys of the slots for abilities, after slot 1's. */
const ABILITY_KEYS = [2, 3, 4, 5, 6] as const;

/** How far down the thumb's corner box the arc's highest slot reaches, in px: its center less half of its 48 px (`hud.css`). */
const THUMB_ARC_TOP = Math.min(...ABILITY_KEYS.map((_, index) => arcPoint(index).y)) - 48 / 2;

/**
 * What a mouse's HUD needs of the window, in px, mirroring `hud.css`. Across: the edge and an 8 px
 * gap on each side, unscaled, plus the scaled width of the 700 px belt, which is wider than the top
 * row's two own frames round a target frame squeezed to its portrait and a short name (650 px).
 * Down: the top edge, the 10 px under the windows, and a 120 px window, unscaled, plus the scaled
 * band above the windows (92 px) and the belt with the menu above it (170 px).
 */
const FIT = { across: { fixed: 2 * (12 + 8), scaled: 700 }, down: { fixed: 12 + 10 + 120, scaled: 92 + 170 } } as const;

/**
 * The narrowest window, in px, in which a mouse's windows stand beside a carrier's panel, mirroring
 * `hud.css` and `chrome.css`: the edge, the 340 px panel, an 8 px gap, the 388 px Character window,
 * and the edge again.
 */
const BESIDE_CARRIER_PANEL_WIDTH = 12 + 340 + 8 + 388 + 12;

/**
 * What stands down a mouse's right edge, in px, each with the 8 px gap left of it, mirroring `hud.css`
 * and `chrome.css`: a carrier's panel and each window. The Emotes window opens on a finger alone.
 */
const RIGHT_EDGE = {
  carrierPanel: 340 + 8,
  windows: { players: 280 + 8, character: 388 + 8, talents: 696 + 8, quests: 280 + 8, emotes: 280 + 8 },
} as const;

/** The windows that stand beside the Character window while it is open, where the window has room for both. */
const BESIDE_CHARACTER = ['players', 'talents', 'quests'] as const;

/**
 * What a mouse's quest tracker needs across, in px, right of the window's middle, mirroring `hud.css`
 * and `chrome.css`. Scaled with the HUD are the right half of the 250 px target frame and the
 * tracker's own 270 px (`--hud-tracker-width`), which its measured width replaces while its list is
 * hidden (`QuestTracker.measureCollapsedWidth`). Unscaled are the 8 px gap and the edge, and what
 * stands down the right edge (`RIGHT_EDGE`). The column under the target frame needs the same less
 * the tracker.
 */
const TRACKER_FIT = { fixed: 8 + 12, targetHalf: 250 / 2, tracker: 270 } as const;

/** The share of their Health at and below which the screen's edge pulses red, as World of Warcraft's does from 35%. */
const LOW_HEALTH_EDGE_SHARE = 0.35;

/**
 * The least a mouse's HUD shrinks to. `hud.css` divides by the scale, so a window too small for any
 * HUD would otherwise divide by nothing or flip it.
 */
const MIN_HUD_SCALE = 0.25;

/** How much a mouse's HUD shrinks to fit a window of this size: 1 where it fits whole, to a thousandth, rounded down. */
function hudScale(width: number, height: number): number {
  const fits = Math.min((width - FIT.across.fixed) / FIT.across.scaled, (height - FIT.down.fixed) / FIT.down.scaled);
  return clamp(Math.floor(fits * 1000) / 1000, MIN_HUD_SCALE, 1);
}

/** Whether two rects on the page share any area. */
function overlaps(a: PageRect, b: PageRect): boolean {
  return a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height;
}

/**
 * A clip for a part of the HUD, which `box` holds on the page, that keeps the whole page but `hole`.
 * A clip is laid in the part's own box before its transform, so each rect is taken back through the
 * part's scale.
 */
function bodyHoleClip(part: HTMLElement, box: PageRect, page: PageRect, hole: PageRect): string {
  const scale = part.offsetWidth > 0 ? box.width / part.offsetWidth : 1;
  const local = (pixels: number): number => Math.round(pixels / scale);
  const outline = ({ left, top, width, height }: PageRect): string =>
    `M ${local(left - box.left)} ${local(top - box.top)} h ${local(width)} v ${local(height)} h ${-local(width)} Z`;
  return `path(evenodd, '${outline(page)} ${outline(hole)}')`;
}

function placeOnThumb(node: HTMLElement, at: { x: number; y: number }): HTMLElement {
  node.style.left = `${at.x}px`;
  node.style.top = `${at.y}px`;
  return node;
}

/** Where in the thumb's corner box a finger's slot for an ability stands, on the arc round slot 1, from the first place at 0. */
function arcPoint(index: number): { x: number; y: number } {
  const radians = ((THUMB.firstDegrees + index * THUMB.stepDegrees) * Math.PI) / 180;
  return { x: THUMB.act.x + THUMB.radius * Math.cos(radians), y: THUMB.act.y - THUMB.radius * Math.sin(radians) };
}

/** Puts a finger's slot for an ability at its place on the arc round slot 1. */
function placeOnArc(node: HTMLElement, index: number): HTMLElement {
  return placeOnThumb(node, arcPoint(index));
}

/** "1 point for your Fighter talents", or for several. */
function treePointsLine(points: number, tree: string): string {
  return points === 1 ? t('1 point for your %@ talents', tree) : t('%1$@ points for your %2$@ talents', String(points), tree);
}

/**
 * What the points the levels from `rose.from` to `rose.to` gave are for, a line for each tree: the
 * role's, then the path's in use. Before a path is taken, its points wait for one, and the first
 * level that gives any says which master shows the paths.
 */
function pointLines(rose: { from: number; to: number }, role: Role, spec: Spec | undefined): string[] {
  const rolePoints = roleTreePoints(rose.to) - roleTreePoints(rose.from);
  const pathPoints = specTreePoints(rose.to) - specTreePoints(rose.from);
  const lines: string[] = [];
  if (rolePoints > 0) lines.push(treePointsLine(rolePoints, roleName(role)));
  if (pathPoints === 0) return lines;
  if (spec !== undefined) lines.push(treePointsLine(pathPoints, pathName(spec)));
  else if (specTreePoints(rose.from) === 0) lines.push(t('%@ can show you two new ways to fight', MASTER_NAMES[role]));
  else if (pathPoints === 1) lines.push(t('1 point waits for the path you choose'));
  else lines.push(t('%@ points wait for the path you choose', String(pathPoints)));
  return lines;
}

function twoDigits(value: number): string {
  return String(value).padStart(2, '0');
}

/** Gives the node the colors the world draws its effects in, as `--hud-*` properties, so a bar or a marker in one never drifts from the scene's. */
function paintEffectColors(node: HTMLElement): void {
  node.style.setProperty('--hud-moonlight', cssColor(MOONLIGHT));
  node.style.setProperty('--hud-raise', cssColor(RAISE_COLOR));
  node.style.setProperty('--hud-dream', cssColor(DREAM_COLOR));
  node.style.setProperty('--hud-rope', cssColor(ROPE_COLOR));
  node.style.setProperty('--hud-telegraph', cssColor(TELEGRAPH_COLOR));
}

/** Gives the node each rarity's color as `--hud-rarity-*`, the color a drop of it is drawn in on the ground. */
function paintRarityColors(node: HTMLElement): void {
  for (const rarity of RARITIES) node.style.setProperty(`--hud-rarity-${rarity}`, cssColor(RARITY_COLORS[rarity]));
}

/** Gives the node the gold and the gray a carrier's quest marker is drawn in, as `--hud-quest-*`, so a quest said under it reads as the markers do. */
function paintQuestColors(node: HTMLElement): void {
  node.style.setProperty('--hud-quest-gold', cssColor(QUEST_MARKER_GOLD));
  node.style.setProperty('--hud-quest-gray', cssColor(QUEST_MARKER_GRAY));
}

/** Gives the node every `--hud-*` color the HUD borrows from the world, so a part standing outside the HUD's root draws in the same palette. */
export function paintHudPalette(node: HTMLElement): void {
  paintEffectColors(node);
  paintRarityColors(node);
  paintQuestColors(node);
}

export class GameHUD {
  readonly root: HTMLElement;
  readonly chatInput: HTMLTextAreaElement;
  /** The place each portrait is drawn in, on the canvas under it: each frame's circle, and the Character window's body. */
  readonly portraits: Record<PortraitSlot, HTMLElement>;

  private readonly coarse: boolean;
  private readonly callbacks: HUDCallbacks;
  private readonly ownFrame: OwnFrame;
  private readonly targetFrame: TargetFrame;
  private readonly clockTime: HTMLElement;
  private readonly clockGlyph: HTMLElement;
  private readonly clockPlace: HTMLElement;
  private readonly clock: HTMLElement;
  private readonly globes: { health: PoolGlobe; spirit: PoolGlobe } | undefined;
  private readonly balance: BalanceMeter;
  private readonly slotOne: SlotOneButton;
  /** What stands in each slot for abilities: the slot of the ability learned for it, or else an empty one. */
  private readonly abilityPlaces: HTMLElement[];
  private readonly emptySlots: HTMLElement[];
  private readonly abilitySlots: (AbilitySlot | undefined)[] = ABILITY_KEYS.map(() => undefined);
  private readonly walk: HTMLButtonElement;
  private readonly gazeLock: GazeLockButton;
  private readonly levelBar = new LevelBar();
  private readonly chat: ChatPane;
  private readonly windows: Record<HUDWindowId, HUDWindow>;
  private readonly players: PlayersList;
  private readonly character: CharacterWindow;
  private readonly talents: TalentWindow;
  /** Puts the abilities of the book on the bar's places. */
  private readonly placer: BarPlacer;
  /** The Talents window as last rendered, which an ability picked up or put down renders again. */
  private talentState: TalentWindowState | undefined;
  /** The player's Shade's own frame, under the player's. */
  private readonly shadeFrame = new ShadeFrame();
  /** The player's own channel, named, above the belt. */
  private readonly ownCast = new CastBar('channel');
  /** World of Warcraft's red screen edge, pulsing while the player's Health is low, under every other part. */
  private readonly lowHealthEdge = element('div', { className: 'hud-low-health hidden', attributes: { 'aria-hidden': 'true' } });
  /** The points left to spend, gold on each part that opens Talents: its menu button, and a finger's ≡ and its Talents entry. */
  private readonly talentBadges: HTMLElement[] = [];
  private shownTalentPoints = 0;
  private readonly reducedMotion = prefersReducedMotion();
  private readonly quests: QuestLogList;
  private readonly emotes: EmoteGrid;
  private readonly tracker: QuestTracker;
  private readonly questFeedback = new QuestFeedback();
  /** Under the target frame: what `standUnderTarget` puts there, then the quest line and the banner, which stand under it while it shows. */
  private readonly underTarget: HTMLElement;
  /** The menu's buttons that open each window, lit while it is open. */
  private readonly windowToggles = new Map<HUDWindowId, HTMLButtonElement>();
  /** The open windows, the newest last. */
  private readonly openWindows: HUDWindowId[] = [];
  /** Whether a carrier's panel is open down the right edge. */
  private carrierPanelOpen = false;
  private viewportWidth = Number.POSITIVE_INFINITY;
  private scale = 1;
  private readonly sheet: HTMLElement | undefined;
  private readonly sheetToggle: HTMLButtonElement | undefined;
  /** What covers the play field whatever is open, beside the windows, the sheet, and the chat. */
  private readonly fixedOccluders: HTMLElement[];
  /** The parts every window stands over: the frames, the clock, the tracker, the belt, the chat, and a carrier's panel. */
  private readonly underWindows: HTMLElement[];
  /** The clip each part under the Character window has, cut round the body's rect (`openBodyHole`). */
  private readonly bodyHoleClips = new Map<HTMLElement, string>();
  private readonly hovered = new Set<HTMLElement>();
  private readonly tooltip: HUDTooltip;
  private readonly now: () => number;
  private readonly wallNow: () => number;
  private shownClock: string | undefined;

  constructor(callbacks: HUDCallbacks, options: HUDOptions) {
    this.callbacks = callbacks;
    this.coarse = options.coarse;
    const now = options.now ?? (() => performance.now());
    this.now = now;
    this.wallNow = options.wallNow ?? (() => Date.now());

    this.ownFrame = new OwnFrame(() => callbacks.onPressOwnFrame(), this.coarse);
    this.targetFrame = new TargetFrame(() => callbacks.onClearTarget());
    this.character = new CharacterWindow(
      callbacks,
      this.coarse,
      () => this.closeWindow('character', true),
      () => this.forgetHover(this.character.card.root),
      () => this.tooltip.hide(),
      now,
      options.signal,
    );
    this.placer = new BarPlacer(
      {
        slots: () => this.abilityPlaces,
        isTalentsOpen: () => this.isWindowOpen('talents'),
        onSetBar: (places) => callbacks.onSetBar(places),
        onPickedChange: () => {
          if (this.talentState !== undefined) this.renderTalents(this.talentState);
        },
        onLift: () => this.tooltip.hide(),
        onRefused: () => callbacks.onRefused(),
      },
      this.coarse,
      options.signal,
    );
    this.talents = new TalentWindow(
      {
        onSpend: (talentId) => callbacks.onSpendTalent(talentId),
        onPick: (abilityId, row) => this.placer.pick(abilityId, row),
        onBookPress: (event, abilityId, source) => this.placer.pressBook(event, abilityId, source),
      },
      this.coarse,
      () => this.closeWindow('talents', true),
      () => this.forgetHover(this.talents.card.root),
      options.signal,
    );
    this.portraits = {
      own: this.ownFrame.portrait,
      target: this.targetFrame.portrait,
      targetOfTarget: this.targetFrame.targetOfTarget.portrait,
      body: this.character.body,
    };
    this.clockGlyph = element('span', { className: 'hud-clock__glyph', attributes: { 'aria-hidden': 'true' } });
    this.clockTime = element('span', { className: 'hud-clock__digits' });
    this.clockPlace = element('span', { className: 'hud-clock__place' });
    this.clock = element('div', {
      className: this.coarse ? 'hud-clock' : 'fantasy-panel hud-clock',
      children: [element('span', { className: 'hud-clock__time', children: [this.clockGlyph, this.clockTime] }), this.clockPlace],
    });
    this.balance = new BalanceMeter(this.coarse ? 'bar' : 'arc');
    this.slotOne = new SlotOneButton(() => callbacks.onToggleEngage(), this.coarse);
    this.emptySlots = ABILITY_KEYS.map((key, index) => {
      const slot = emptySlot(key, this.coarse);
      slot.dataset['barPlace'] = String(index);
      // An empty slot does nothing but take the ability picked up in the book.
      slot.addEventListener('click', () => {
        if (!this.placer.swallow()) this.placer.placePicked(index);
      });
      return slot;
    });
    this.abilityPlaces = [...this.emptySlots];
    this.walk = walkButton(() => callbacks.onToggleWalk(), this.coarse);
    this.gazeLock = new GazeLockButton(() => callbacks.onToggleGazeLock(), this.coarse);

    this.chat = new ChatPane(
      { onSubmit: (text) => callbacks.onSubmitChat(text), onFocusChange: (focused) => callbacks.onChatFocusChange(focused) },
      options.tables,
      options.locale,
      this.coarse,
      now,
    );
    this.chatInput = this.chat.input;

    this.players = new PlayersList(
      (name) => callbacks.onPressPlayer(name),
      () => callbacks.onPressOwnFrame(),
    );
    this.quests = new QuestLogList(
      (questId) => callbacks.onShareQuest(questId),
      (questId) => callbacks.onAbandonQuest(questId),
      (carrierId) => callbacks.carrierName(carrierId),
    );
    this.tracker = new QuestTracker(
      this.coarse,
      (carrierId) => callbacks.carrierName(carrierId),
      () => this.openWindow('quests', true),
      () => this.placeTracker(),
    );
    this.emotes = new EmoteGrid((choice) => callbacks.onEmote(choice));
    this.windows = {
      players: new HUDWindow(t('Players'), () => this.closeWindow('players', true), this.players.nodes),
      character: this.character.window,
      talents: this.talents.window,
      quests: new HUDWindow(t('Quest log'), () => this.closeWindow('quests', true), this.quests.nodes, this.quests.count),
      emotes: new HUDWindow(t('Emotes'), () => this.closeWindow('emotes', true), [this.emotes.root]),
    };
    this.windows.players.root.classList.add('hud-window--players');
    this.windows.quests.root.classList.add('hud-window--quests');
    this.windows.emotes.root.classList.add('hud-window--emotes');

    let layout: HTMLElement[];
    if (this.coarse) {
      this.globes = undefined;
      const sheetButton = (label: string, art: HUDGlyph, onPress: () => void, badge = false): HTMLButtonElement => {
        const node = element('button', {
          className: 'fantasy-button hud-sheet__item',
          attributes: { type: 'button' },
          children: [glyph(art), element('span', { text: label }), ...(badge ? [this.talentBadge()] : [])],
        });
        node.addEventListener('click', onPress);
        return node;
      };
      const sheet = element('nav', {
        className: 'fantasy-panel fantasy-panel--opaque hud-sheet hidden',
        attributes: { 'aria-label': t('Menu') },
        children: [
          sheetButton(t('Players'), HUD_ICONS.players, () => this.openWindow('players', true)),
          sheetButton(t('Character'), HUD_ICONS.character, () => this.openWindow('character', true)),
          sheetButton(t('Talents'), HUD_ICONS.talents, () => this.openWindow('talents', true), true),
          sheetButton(t('Quest log'), HUD_ICONS.quests, () => this.openWindow('quests', true)),
          sheetButton(t('Emotes'), HUD_ICONS.emotes, () => this.openWindow('emotes', true)),
          sheetButton(t('Settings'), HUD_ICONS.settings, () => this.openSettings()),
        ],
      });
      this.sheet = sheet;
      this.sheetToggle = setTip(
        iconButton(t('Menu'), glyph(HUD_ICONS.menu), () => this.setSheetOpen(isHidden(sheet)), {
          className: 'fantasy-button fantasy-button--compact hud-sheet-toggle',
        }),
      );
      this.sheetToggle.setAttribute('aria-expanded', 'false');
      this.sheetToggle.append(this.talentBadge());
      const nextTarget = nextTargetButton(() => callbacks.onNextTarget());
      const pickup = pickupButton(() => callbacks.onPickUp());
      const strip = element('div', {
        className: 'hud-strip',
        children: [this.ownFrame.root, this.targetFrame.root, element('span', { className: 'hud-strip__spacer' }), this.clock, this.sheetToggle],
      });
      const thumb = element('div', {
        className: 'hud-thumb',
        children: [
          placeOnThumb(this.slotOne.root, THUMB.act),
          ...this.emptySlots.map((slot, index) => placeOnArc(slot, index)),
          placeOnThumb(this.walk, THUMB.walk),
          placeOnThumb(this.gazeLock.root, THUMB.lock),
          placeOnThumb(nextTarget, THUMB.nextTarget),
          placeOnThumb(pickup, THUMB.pickup),
        ],
      });
      layout = [strip, this.shadeFrame.root, this.sheet, this.tracker.root, this.ownCast.root, this.balance.root, this.levelBar.root, thumb, this.chat.root];
      this.fixedOccluders = [
        this.ownFrame.root,
        this.ownFrame.timed.root,
        this.targetFrame.root,
        this.targetFrame.timed.root,
        this.targetFrame.cast.root,
        this.targetFrame.targetOfTarget.root,
        this.ownCast.root,
        this.clock,
        this.sheetToggle,
        this.balance.root,
        this.levelBar.root,
        this.slotOne.root,
        this.walk,
        this.gazeLock.root,
        nextTarget,
        pickup,
      ];
      this.trackHover(strip, thumb, this.sheet, this.tracker.root, this.balance.root, this.levelBar.root);
    } else {
      this.sheet = undefined;
      this.sheetToggle = undefined;
      this.globes = { health: new PoolGlobe('health', t('Health')), spirit: new PoolGlobe('spirit', t('Spirit')) };
      const slots = element('div', {
        className: 'hud-slots',
        children: [this.slotOne.root, ...this.emptySlots, this.gazeLock.root, this.walk],
      });
      const panel = element('div', { className: 'fantasy-panel hud-belt__panel', children: [this.ownCast.root, this.balance.root, slots, this.levelBar.root] });
      const menuButton = (id: keyof typeof WINDOW_KEYS, label: string, art: HUDGlyph): HTMLButtonElement => {
        const key = WINDOW_KEYS[id][0].toUpperCase();
        const node = setTip(
          iconButton(label, glyph(art), () => this.toggleWindow(id), { className: 'fantasy-button fantasy-button--compact hud-menu__item' }),
          () => ({ title: label, aside: key, ...(id === 'talents' && this.shownTalentPoints > 0 ? { lines: [this.talentPointsLine()] } : {}) }),
        );
        if (id === 'talents') node.append(this.talentBadge());
        node.setAttribute('aria-pressed', 'false');
        this.windowToggles.set(id, node);
        return node;
      };
      const menu = element('nav', {
        className: 'hud-menu',
        attributes: { 'aria-label': t('Menu') },
        children: [
          menuButton('players', t('Players'), HUD_ICONS.players),
          menuButton('character', t('Character'), HUD_ICONS.character),
          menuButton('talents', t('Talents'), HUD_ICONS.talents),
          menuButton('quests', t('Quest log'), HUD_ICONS.quests),
          setTip(
            iconButton(t('Settings'), glyph(HUD_ICONS.settings), () => this.openSettings(), {
              className: 'fantasy-button fantasy-button--compact hud-menu__item',
            }),
          ),
        ],
      });
      const belt = element('div', { className: 'hud-belt', children: [this.globes.health.root, panel, this.globes.spirit.root, menu] });
      layout = [this.ownFrame.root, this.shadeFrame.root, this.targetFrame.root, this.clock, this.tracker.root, belt, this.chat.root];
      this.fixedOccluders = [
        this.ownFrame.root,
        this.ownFrame.timed.root,
        this.targetFrame.root,
        this.targetFrame.timed.root,
        this.targetFrame.cast.root,
        this.targetFrame.targetOfTarget.root,
        this.ownCast.root,
        this.clock,
        this.globes.health.root,
        panel,
        this.globes.spirit.root,
        menu,
      ];
      this.trackHover(this.ownFrame.root, this.targetFrame.root, this.clock, this.tracker.root, belt, this.chat.root);
    }
    this.trackHover(
      this.windows.players.root,
      this.windows.character.root,
      this.windows.talents.root,
      this.windows.quests.root,
      this.windows.emotes.root,
      this.character.card.root,
      this.talents.card.root,
      this.shadeFrame.root,
      ...(this.coarse ? [this.chat.root] : []),
    );

    this.underWindows = layout;
    this.underTarget = element('div', { className: 'hud-under-target', children: [this.questFeedback.line, this.questFeedback.banner] });
    this.root = element('div', {
      className: `hud ${this.coarse ? 'hud--coarse' : 'hud--fine'}`,
      children: [
        this.lowHealthEdge,
        ...layout,
        this.underTarget,
        this.windows.players.root,
        this.windows.character.root,
        this.windows.talents.root,
        this.windows.quests.root,
        this.windows.emotes.root,
        this.character.card.root,
        this.talents.card.root,
        this.character.notice,
        this.character.ghost,
        this.placer.notice,
        this.placer.ghost,
      ],
    });
    this.tooltip = new HUDTooltip(this.root, now, options.signal);
    this.root.append(this.tooltip.root, ...this.tooltip.besideRoots);
    this.root.style.setProperty('--hud-thumb-width', `${THUMB.width}px`);
    this.root.style.setProperty('--hud-thumb-height', `${THUMB.height}px`);
    this.root.style.setProperty('--hud-thumb-arc-top', `${THUMB_ARC_TOP}px`);
    paintHudPalette(this.root);
    // A control pressed with the pointer hands the keyboard straight back to the world, so Enter
    // opens the chat rather than pressing the control again. A keyboard press keeps it.
    this.root.addEventListener(
      'click',
      (event) => {
        const pressed = event.target instanceof Element ? event.target.closest('button') : null;
        if (event.detail > 0 && pressed !== null) pressed.blur();
      },
      true,
    );
  }

  /** What covers the play field now: the frames, the belt or the thumb's slots, the quest tracker, and whatever window, item card, sheet, or chat is open. */
  get occluders(): HTMLElement[] {
    return [
      ...this.fixedOccluders,
      this.tracker.root,
      // A mouse's ability slots lie within the belt's panel.
      ...(this.coarse ? this.abilityPlaces : []),
      ...this.chat.occluders,
      this.windows.players.root,
      this.windows.character.root,
      this.windows.talents.root,
      this.windows.quests.root,
      this.windows.emotes.root,
      this.character.card.root,
      this.talents.card.root,
      this.shadeFrame.root,
      ...(this.sheet === undefined ? [] : [this.sheet]),
    ];
  }

  get chatOpen(): boolean {
    return this.chat.isOpen;
  }

  /** Stands a prompt at the head of the column under the target frame, which scales with the HUD and stands over the windows and a carrier's panel. */
  standUnderTarget(prompt: HTMLElement): void {
    this.underTarget.prepend(prompt);
  }

  /**
   * Stands a carrier's panel among the HUD's parts, in the stacking `hud.css` gives it, so the prompt,
   * the line, and the banner under the target frame stand over it. A press on its buttons hands the
   * keyboard back to the world, as on every HUD part.
   */
  standCarrierPanel(panel: HTMLElement): void {
    this.root.append(panel);
    this.underWindows.push(panel);
  }

  /** A mouse's HUD shrinks evenly to fit a window too small for it. A finger's layout keeps its size. */
  setViewport(width: number, height: number): void {
    if (this.coarse) return;
    this.viewportWidth = width;
    this.scale = hudScale(width, height);
    this.root.style.setProperty('--hud-scale', String(this.scale));
    this.placeBesideCarrierPanel();
  }

  /**
   * Whether a carrier's panel is open down the right edge. On a mouse with room for both, the windows
   * stand to its left. Elsewhere the panel opening closes every window, as a finger's windows take
   * turns. What a window opening does to the panel is the shell's to decide (`onWindowOpened`).
   */
  setCarrierPanelOpen(open: boolean): void {
    if (open === this.carrierPanelOpen) return;
    this.carrierPanelOpen = open;
    this.placeBesideCarrierPanel();
  }

  /** Whether the windows stand beside a carrier's panel: on a mouse in a window wide enough for both. */
  get windowsBesideCarrierPanel(): boolean {
    return !this.coarse && this.viewportWidth >= BESIDE_CARRIER_PANEL_WIDTH;
  }

  private placeBesideCarrierPanel(): void {
    const beside = this.carrierPanelOpen && this.windowsBesideCarrierPanel;
    this.root.classList.toggle('hud--beside-carrier-panel', beside);
    if (this.carrierPanelOpen && !beside) for (const id of [...this.openWindows]) this.closeWindow(id);
    this.placeWindows();
  }

  /**
   * On a mouse the Players window, Talents, and the Quest log stand beside the Character window while
   * it is open, where the window has room for both: the edge each side, what stands down the right
   * edge, and both windows. Windows that share a place stack with the newer over the older.
   */
  private placeWindows(): void {
    const panel = this.carrierPanelOpen ? RIGHT_EDGE.carrierPanel : 0;
    const character = this.openWindows.includes('character');
    for (const id of BESIDE_CHARACTER) {
      const across = 2 * 12 + panel + RIGHT_EDGE.windows.character + RIGHT_EDGE.windows[id] - 8;
      this.windows[id].root.classList.toggle('hud-window--beside', !this.coarse && character && across <= this.viewportWidth);
    }
    this.placeTracker();
  }

  /** How far in from a mouse's right edge, in px, what stands down it reaches, the gap left of it included. */
  private get rightEdgeReach(): number {
    const beside = (id: HUDWindowId): boolean => this.windows[id].root.classList.contains('hud-window--beside');
    const widest = (ids: HUDWindowId[]): number => Math.max(0, ...ids.map((id) => RIGHT_EDGE.windows[id]));
    const panel = this.carrierPanelOpen ? RIGHT_EDGE.carrierPanel : 0;
    return panel + widest(this.openWindows.filter((id) => !beside(id))) + widest(this.openWindows.filter(beside));
  }

  /**
   * The quest tracker stands under the clock, and on a mouse left of what is open down the right
   * edge where there is room beside the target frame, as the windows stand beside a carrier's panel.
   * Elsewhere it gives way to what is open there. It does not show with no quest held, nor while the
   * Quest log, which says the same, is open. The column under the target frame keeps clear of what
   * stands down the right edge, and of the tracker while it shows. Where that leaves the column no
   * room beside the target frame, as on a finger whenever a window or a panel is open, the line and
   * the banners stand at its foot instead, over the windows, clear of every window's heading.
   */
  private placeTracker(): void {
    const reach = this.coarse ? 0 : this.rightEdgeReach;
    const collapsedWidth = this.tracker.empty || isHidden(this.root) ? undefined : this.tracker.measureCollapsedWidth();
    const trackerWidth = collapsedWidth ?? TRACKER_FIT.tracker;
    const besideTarget = (across: number): boolean => TRACKER_FIT.fixed + (TRACKER_FIT.targetHalf + across) * this.scale + reach <= this.viewportWidth / 2;
    const clear = !this.carrierPanelOpen && this.openWindows.length === 0;
    const columnRoom = this.coarse ? clear : besideTarget(0);
    const room = this.coarse ? clear : (!this.carrierPanelOpen || this.windowsBesideCarrierPanel) && besideTarget(trackerWidth);
    this.root.style.setProperty('--hud-tracker-beside', `${reach}px`);
    if (collapsedWidth === undefined) this.root.style.removeProperty('--hud-tracker-across');
    else this.root.style.setProperty('--hud-tracker-across', `${collapsedWidth}px`);
    const shown = !this.tracker.empty && !this.openWindows.includes('quests') && room;
    setHidden(this.tracker.root, !shown);
    this.root.classList.toggle('hud--tracker-shown', shown);
    this.root.classList.toggle('hud--said-at-foot', !columnRoom);
  }

  get shown(): boolean {
    return !isHidden(this.root);
  }

  /** Before the player stands in the world nothing of the HUD shows, and whatever was open closes. */
  setShown(shown: boolean): void {
    if (shown === !isHidden(this.root)) return;
    setHidden(this.root, !shown);
    if (!shown) {
      this.tooltip.hide();
      this.questFeedback.clear();
      for (const id of [...this.openWindows]) this.closeWindow(id);
      this.setSheetOpen(false);
    }
    this.chat.setShown(shown);
  }

  /** The player's own pools: the globes on a mouse, the bars on a finger's own frame, and Balance on both. */
  renderPools(energy: Energy): void {
    this.balance.render(energy.balanceCurrent, energy.balanceMax);
    this.ownFrame.renderPools(energy);
    this.globes?.health.render(energy.healthCurrent, energy.healthMax);
    this.globes?.spirit.render(energy.spiritCurrent, energy.spiritMax);
  }

  /** Walk lit while the player walks rather than runs. */
  renderWalk(walking: boolean): void {
    this.walk.setAttribute('aria-pressed', String(walking));
  }

  /** Flashes the Balance a swing that landed gave back. */
  flashBalanceGivenBack(): void {
    this.balance.flashGivenBack();
  }

  /** The facing lock lit while the facing is held, on the target or the walk. */
  renderGazeLock(held: boolean): void {
    this.gazeLock.render(held);
  }

  renderSlotOne(engaged: boolean, action: EngageAction | undefined, targetFallen: boolean, refusal: AttackRefusal | undefined): void {
    this.slotOne.render(engaged, action, targetFallen, refusal);
  }

  /**
   * The bar in use on slots 2 to 6, each place's ability or an empty slot. Each ability keeps its
   * slot while it stays in the same place.
   */
  renderAbilities(slots: readonly (AbilitySlotState | undefined)[]): void {
    const nowMs = this.now();
    ABILITY_KEYS.forEach((key, index) => {
      const state = slots[index];
      let node = this.emptySlots[index]!;
      if (state !== undefined) {
        const { abilityId } = state;
        let slot = this.abilitySlots[index];
        if (slot?.abilityId !== abilityId) {
          slot = new AbilitySlot(abilityId, key, () => this.pressSlot(index, abilityId), this.coarse);
          slot.root.dataset['barPlace'] = String(index);
          this.abilitySlots[index] = slot;
        }
        slot.render(state, nowMs);
        node = slot.root;
      }
      if (node === this.abilityPlaces[index]) return;
      if (this.coarse) placeOnArc(node, index);
      this.abilityPlaces[index]!.replaceWith(node);
      this.abilityPlaces[index] = node;
    });
  }

  /** A press on a slot holding an ability: it takes the ability picked up in the book, if one is, and else uses its own. */
  private pressSlot(index: number, abilityId: AbilityId): void {
    if (this.placer.swallow() || this.placer.placePicked(index)) return;
    this.callbacks.onUseAbility(abilityId);
  }

  /** The key of slot `index + 2` puts the ability picked up in the book there. Reports whether one was picked up. */
  placePicked(index: number): boolean {
    return this.placer.placePicked(index);
  }

  /** The player's level and how far toward the next, on the level bar. */
  renderProgression(progression: ProgressionMessage): void {
    this.levelBar.render(progression);
  }

  /** The Talents window, and the points left to spend on each part that opens it, which pulses as a point arrives. */
  renderTalents(state: Omit<TalentWindowState, 'picked'>): void {
    const shown = { ...state, picked: this.placer.picked };
    this.talentState = shown;
    this.placer.render(barOf(state.progression.bar), state.inFight);
    this.talents.render(shown);
    const { role, spec, level, talents } = state.progression;
    const points = role === undefined ? 0 : pointsLeft(talents, role, spec, level);
    if (points === this.shownTalentPoints) return;
    const arrived = points > this.shownTalentPoints;
    this.shownTalentPoints = points;
    for (const badge of this.talentBadges) {
      badge.textContent = String(points);
      setHidden(badge, points === 0);
      badge.classList.remove('hud-badge--new');
      // A class added back in the same frame restarts nothing, so the pulse waits for a layout.
      if (arrived && !this.reducedMotion) {
        void badge.offsetWidth;
        badge.classList.add('hud-badge--new');
      }
    }
    const said = points === 0 ? undefined : this.talentPointsLine();
    for (const badge of this.talentBadges) {
      const part = badge.parentElement;
      if (said === undefined) part?.removeAttribute('aria-description');
      else part?.setAttribute('aria-description', said);
    }
  }

  /**
   * Says experience gained beside the level bar, and a level risen as a banner over the world, under
   * the level what the levels' talent points are for and, where there is room for it, what they gave
   * the pools, with the bar's track flashing. `role` is the player's, whose talents the points are for.
   */
  showExperience(gathered: number, rose: { from: number; to: number } | undefined, role: Role | undefined, spec: Spec | undefined): void {
    const nowMs = this.now();
    this.levelBar.showGain(gathered, nowMs);
    if (rose === undefined) return;
    this.levelBar.flashRisen();
    const [before, after] = [levelStats(rose.from), levelStats(rose.to)];
    const gains = [
      t('+%@ Health', String(after.healthMax - before.healthMax)),
      t('+%@ Balance', String(after.balanceMax - before.balanceMax)),
      t('+%@ Spirit', String(after.spiritMax - before.spiritMax)),
    ].join(' · ');
    this.questFeedback.showLevelUp(
      t('Level %@', String(rose.to)),
      role === undefined ? [] : pointLines(rose, role, spec),
      this.coarse ? undefined : gains,
      nowMs,
    );
  }

  /** Says a master's reset as a banner over the world, with the points the player then has to spend. */
  showTalentsReset(points: number): void {
    this.questFeedback.showLevelUp(t('Talents reset'), [pointsToSpendLine(points)], undefined, this.now());
  }

  private talentPointsLine(): string {
    return pointsToSpendLine(this.shownTalentPoints);
  }

  /** A gold badge of the points left to spend, hidden while none is. */
  private talentBadge(): HTMLElement {
    const badge = element('span', { className: 'hud-badge hidden', attributes: { 'aria-hidden': 'true' } });
    this.talentBadges.push(badge);
    return badge;
  }

  renderSelf(state: OwnFrameState): void {
    this.ownFrame.render(state, this.now());
    this.ownCast.render(state.channel === undefined ? undefined : channelTiming(state.channel), this.now());
  }

  /** The red screen edge, pulsing while the player stands with their Health at `LOW_HEALTH_EDGE_SHARE` or below. */
  renderLowHealth(healthShare: number | undefined, fallen: boolean): void {
    setHidden(this.lowHealthEdge, fallen || healthShare === undefined || healthShare > LOW_HEALTH_EDGE_SHARE);
  }

  /** The player's Shade's frame, under their own, while it stands and as it fades out falling. */
  renderShade(state: ShadeState | undefined): void {
    this.shadeFrame.render(state, this.now());
  }

  /**
   * Says a path taken as a banner over the world: "You are now a" over its name, then what it gave
   * the first time, or that its talents and slots are as they were left, what went to the bag, and an
   * ability the bar had no empty place for.
   */
  showPathTaken({ spec, again, stowed, waiting }: PathTaken): void {
    const { abilities, passiveKey } = SPEC_GRANTS[spec];
    const pieces = [...abilities.map((abilityId) => abilityName(abilityId, t)), ...(passiveKey === undefined ? [] : [t(passiveKey)])];
    const lines = [
      ...(again ? [] : [pieces.length === 1 ? t('You learned %@.', pieces[0]!) : t('You learned %1$@ and %2$@.', pieces[0]!, pieces[1]!)]),
      ...stowed.map((item) => t('Your %@ went into your bag.', itemTitle(item))),
      ...(waiting === undefined ? [] : [t('Your slots are full. %@ waits in Talents, under Abilities.', abilityName(waiting, t))]),
      ...(again ? [t('Your talents and your slots are as you left them.')] : []),
    ];
    this.questFeedback.showPathTaken(t('You are now a'), pathName(spec), lines, this.now());
  }

  /** `ownLevel` is the player's, which a nightmare targeted is colored against. */
  renderTarget(target: FramedEntity | undefined, gazeLocked: boolean, ownLevel: number): void {
    this.targetFrame.render(target, gazeLocked, ownLevel, this.now());
  }

  renderChat(lines: readonly ChatLine[]): void {
    this.chat.renderLines(lines);
  }

  renderPlayers(players: readonly string[], selection: PlayersSelection): void {
    this.players.render(players, selection);
  }

  /** `people` is the player's, `undefined` for one this build does not know, and `shopLocked` whether the shop's trades are locked while the shop is open, `undefined` with no shop open. */
  renderCharacter(inventory: Inventory, progression: ProgressionMessage, people: People | undefined, shopLocked: boolean | undefined): void {
    this.character.render(inventory, progression, people, shopLocked);
  }

  /** Shows a tab of the Character window. */
  showCharacterTab(tab: CharacterTab): void {
    this.character.showTab(tab);
  }

  /** The places in the Emotes window, as `emoteChoices` gives them for the player's own body and target. */
  renderEmotes(places: readonly EmotePlace[]): void {
    this.emotes.render(places);
  }

  /** `bounties` are the day's, `level` is the player's, which a bounty's experience is read against, and `role` the player's, which a set piece it pays is of. */
  renderQuests(quests: QuestLog, bounties: readonly Bounty[], level: number, role: Role | undefined): void {
    const wallMs = this.wallNow();
    this.quests.render(quests, bounties, level, role, wallMs);
    this.tracker.render(quests, wallMs);
    this.placeTracker();
  }

  /**
   * Says over the world what a quest taken on asks for, what moved in a quest held, a line's count or
   * the quest done, which it lists first in the tracker, or what a quest turned in paid.
   */
  showQuestNews(news: QuestNews): void {
    const { held } = news;
    switch (news.kind) {
      case 'accepted':
        this.tracker.moved(held.questId);
        this.questFeedback.showAccepted(acceptedSaid(held), this.now());
        return;
      case 'progress':
        this.tracker.moved(held.questId);
        this.questFeedback.showCount(objectiveCount(news.line), this.now());
        return;
      case 'done':
        this.tracker.moved(held.questId);
        this.questFeedback.showDone(
          {
            title: t('%@ complete', questTitle(heldQuest(held), held.definition)),
            returnTo: returnLine(held, (carrierId) => this.callbacks.carrierName(carrierId)),
          },
          this.now(),
        );
        return;
      case 'turnedIn':
        this.questFeedback.showTurnIn(turnInSaid(news), this.now());
        return;
    }
  }

  /** What the quest tracker says, in its order, and how it shows: at all, its list under the heading, and a finger's list folded to its first quest. */
  get questTracker(): { shown: boolean; listShown: boolean; folded: boolean; quests: readonly TrackedQuest[] } {
    const { listShown, folded, quests } = this.tracker;
    return { shown: !isHidden(this.root) && !isHidden(this.tracker.root), listShown, folded, quests };
  }

  /** How far the Character window's body is turned from its usual view, in radians. */
  bodyTurn(nowMs: number): number {
    return this.character.bodyTurn(nowMs);
  }

  /** The Character window's page the body is laid on, past whose edges the body does not show. */
  get bodyPage(): HTMLElement {
    return this.character.bodyPage;
  }

  /**
   * Leaves the Character window's plate open over the part of the body's rect that shows, and cuts
   * that rect out of every part of the HUD under the window that reaches it, the windows opened
   * before it among them, so the body the scene draws on the canvas under them all shows. A window
   * opened after it covers the body.
   */
  openBodyHole(body: PageRect): void {
    const characterAt = this.openWindows.indexOf('character');
    const under =
      characterAt < 0 || body.width <= 0 || body.height <= 0
        ? []
        : [...this.underWindows, ...this.openWindows.slice(0, characterAt).map((id) => this.windows[id].root)];
    const page = under.length === 0 ? undefined : this.root.getBoundingClientRect();
    const clips = [...this.underWindows, ...Object.values(this.windows).map((window) => window.root)].map((part) => {
      if (page === undefined || !under.includes(part)) return { part, clip: '' };
      const box = part.getBoundingClientRect();
      return { part, clip: overlaps(box, body) ? bodyHoleClip(part, box, page, body) : '' };
    });
    this.character.openBodyHole(body);
    for (const { part, clip } of clips) {
      if ((this.bodyHoleClips.get(part) ?? '') === clip) continue;
      this.bodyHoleClips.set(part, clip);
      part.style.clipPath = clip;
    }
  }

  /**
   * What moves with time rather than with a frame from the server: the clock's minute, the chat's
   * fading, the line and the banner over the world ending, a gain of experience ending, the seconds
   * left on cooldowns, effects, and cast bars, a fallen Shade's frame fading out, and the time a
   * bounty held has left. The tip shown also follows its part.
   */
  tick(nowMs: number, clock: HUDClock): void {
    const wallMs = this.wallNow();
    this.tracker.tick(wallMs);
    this.quests.tick(wallMs);
    this.chat.tick(nowMs);
    this.questFeedback.tick(nowMs);
    this.levelBar.tick(nowMs);
    for (const slot of this.abilitySlots) slot?.tick(nowMs);
    this.shadeFrame.tick(nowMs);
    this.ownFrame.effects.tick(nowMs);
    this.targetFrame.effects.tick(nowMs);
    this.targetFrame.cast.tick(nowMs);
    this.ownCast.tick(nowMs);
    this.tooltip.refresh(nowMs);
    const shown = JSON.stringify([clock.worldSeconds === undefined ? null : Math.floor(clock.worldSeconds / 60), clock.place ?? null]);
    if (shown === this.shownClock) return;
    this.shownClock = shown;
    if (clock.worldSeconds === undefined) {
      this.clockGlyph.textContent = '';
      this.clockTime.textContent = '';
    } else {
      const { hour, minute } = calendarFromWorldSeconds(clock.worldSeconds);
      const day = sunIsUp(hourOfDay(clock.worldSeconds));
      this.clockGlyph.textContent = day ? '☀' : '☾';
      this.clockGlyph.classList.toggle('hud-clock__glyph--day', day);
      this.clockTime.textContent = `${twoDigits(hour)}:${twoDigits(minute)}`;
    }
    this.clockPlace.textContent = clock.place ?? '';
  }

  /** Brings the chat's faded lines back when the pointer comes to rest over where they lie. */
  revealChatAt(x: number, y: number): void {
    this.chat.revealAt(x, y);
  }

  /** Opens the chat and gives its field the keyboard, closing the menu sheet. */
  openChat(): void {
    this.setSheetOpen(false);
    this.chat.openChat();
  }

  closeChat(): void {
    this.chat.closeChat();
  }

  /**
   * Escape closes what the HUD has open, one thing at a time: the menu sheet, an item carried, an
   * item's card, then the newest window. Reports whether it closed anything. The chat is the shell's to close.
   */
  escape(): boolean {
    if (this.sheet !== undefined && !isHidden(this.sheet)) {
      this.setSheetOpen(false);
      return true;
    }
    if (this.character.cancelCarry()) return true;
    for (const card of [this.character.card, this.talents.card]) {
      if (card.key === undefined) continue;
      card.close();
      return true;
    }
    if (this.placer.cancelCarry() || this.placer.dropPicked()) return true;
    const newest = this.openWindows.at(-1);
    if (newest === undefined) return false;
    this.closeWindow(newest, true);
    return true;
  }

  /** Whether a window is open. */
  isWindowOpen(id: HUDWindowId): boolean {
    return this.openWindows.includes(id);
  }

  /** The player's menu button or window key, which opens the window or closes it. */
  toggleWindow(id: HUDWindowId): void {
    if (this.openWindows.includes(id)) this.closeWindow(id, true);
    else this.openWindow(id, true);
  }

  /**
   * Opens a window on top of the others. A finger's layout shows one at a time, in the sheet's place.
   * `byPlayer` when the player asked for it, rather than the game.
   */
  openWindow(id: HUDWindowId, byPlayer = false): void {
    if (this.coarse) for (const other of [...this.openWindows]) if (other !== id) this.closeWindow(other);
    this.setSheetOpen(false);
    const at = this.openWindows.indexOf(id);
    if (at >= 0) this.openWindows.splice(at, 1);
    this.openWindows.push(id);
    this.showWindows();
    this.callbacks.onWindowOpened(id);
    if (byPlayer && at < 0) this.callbacks.onPlayerToggledWindow(id, true);
  }

  /** Closes a window, `byPlayer` when the player asked for it, rather than the game. */
  closeWindow(id: HUDWindowId, byPlayer = false): void {
    const at = this.openWindows.indexOf(id);
    if (at < 0) return;
    this.openWindows.splice(at, 1);
    this.showWindows();
    this.callbacks.onWindowClosed(id);
    if (byPlayer) this.callbacks.onPlayerToggledWindow(id, false);
  }

  private showWindows(): void {
    for (const [id, window] of Object.entries(this.windows) as [HUDWindowId, HUDWindow][]) {
      const order = this.openWindows.indexOf(id);
      setHidden(window.root, order < 0);
      window.root.style.setProperty('--hud-window-order', String(order));
      this.windowToggles.get(id)?.setAttribute('aria-pressed', String(order >= 0));
      if (order < 0) this.forgetHover(window.root);
    }
    this.placeWindows();
    // What the Character window and Talents have under way goes with them.
    if (!this.openWindows.includes('character')) this.character.closed();
    if (!this.openWindows.includes('talents')) {
      this.talents.closed();
      this.placer.dropPicked();
    }
  }

  private openSettings(): void {
    this.setSheetOpen(false);
    this.callbacks.onOpenSettings();
  }

  private setSheetOpen(open: boolean): void {
    if (this.sheet === undefined || this.sheetToggle === undefined) return;
    setHidden(this.sheet, !open);
    this.sheetToggle.setAttribute('aria-expanded', String(open));
    if (!open) this.forgetHover(this.sheet);
  }

  /**
   * A pointer sliding straight from one part to the next can report the enter before the exit, so
   * the hovered set rather than one flag keeps the aggregate steady through that reorder.
   */
  private trackHover(...nodes: HTMLElement[]): void {
    for (const node of nodes) {
      node.addEventListener('pointerenter', () => this.setHovered(node, true));
      node.addEventListener('pointerleave', () => this.setHovered(node, false));
    }
  }

  /** A part that hides under the pointer reports no leave. */
  private forgetHover(node: HTMLElement): void {
    this.setHovered(node, false);
  }

  private setHovered(node: HTMLElement, hovering: boolean): void {
    const was = this.hovered.size > 0;
    if (hovering) this.hovered.add(node);
    else this.hovered.delete(node);
    const is = this.hovered.size > 0;
    if (was !== is) this.callbacks.onHoverChange(is);
  }
}
