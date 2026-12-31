import {
  CON_COLORS,
  MASTER_NAMES,
  SPEC_GRANTS,
  calendarFromWorldSeconds,
  clamp,
  heldQuest,
  hourOfDay,
  itemCondition,
  barOf,
  levelStats,
  pointsLeft,
  roleTreePoints,
  specTreePoints,
  sunIsUp,
  isNearlyWornOut,
} from '@somnio/core';
import type { AbilityId, AttackRefusal, Bar, EngageAction, Inventory, People, QuestLog, QuestOrBountyId, TalentId, ChestPlace } from '@somnio/core';
import { CONDITIONS, RARITIES } from '@somnio/protocol';
import type { Energy, EquipSlot, ProgressionMessage, Role, Service, Spec } from '@somnio/protocol';
import type { AbilitySlotState, ChatLine, GearWorn, PathTaken, QuestNews, ServiceCarrier, ShadeState } from '@/client';
import { abilityName, t } from '@/i18n';
import type { CatalogLocale, CatalogTables } from '@/i18n';
import { DREAM_COLOR, MOONLIGHT, RAISE_COLOR, TELEGRAPH_COLOR } from '@/scene/combatEffects';
import { RARITY_COLORS } from '@/scene/lootMarkers';
import { HEALTH_COLORS, LEVEL_COLORS } from '@/scene/nameplates';
import { QUEST_MARKER_GOLD, QUEST_MARKER_GRAY } from '@/scene/questMarkers';
import { cssColor } from '@/scene/overlayArt';
import { ROPE_COLOR } from '@/scene/ropes';
import type { LivePortraitSlot, PageRect } from '@/scene/portraits';
import { BarPlacer } from './barPlacer';
import { AbilitySlot, BalanceMeter, GazeLockButton, LevelBar, PoolGlobe, SlotOneButton, emptySlot, nextTargetButton, pickupButton, walkButton } from './belt';
import { ChatPane } from './chatPane';
import { EmoteGrid } from './emoteWheel';
import type { EmoteChoice, EmotePlace } from './emoteWheel';
import { GiveUpCard } from './giveUpCard';
import { PortraitHoles } from './portraitHoles';
import type { PortraitPlace } from './portraitHoles';
import { element, iconButton, isHidden, prefersReducedMotion, setHidden } from './dom';
import { HUD_ICONS, glyph } from './hudIcons';
import type { HUDGlyph } from './hudIcons';
import { HUDTooltip, actsOnLift, setTip } from './hudTooltip';
import type { Tip } from './hudTooltip';
import type { KeyboardInset } from './keyboardInset';
import { CharacterWindow } from './characterWindow';
import type { CharacterSituation, CharacterTab } from './characterWindow';
import { MapPainter } from './mapPainter';
import type { MapState, PaintedMap } from './mapPainter';
import { MapWindow } from './mapWindow';
import { SmallMap } from './smallMap';
import { STICK_ZONE, ThumbStick } from './thumbStick';
import type { ThumbStickCallbacks } from './thumbStick';
import { HUDWindow, PlayersList } from './hudWindows';
import type { PlayersSelection } from './hudWindows';
import { NearbyFrames } from './nearbyFrames';
import type { NearbyView } from './nearbyFrames';
import { QuestFeedback } from './questFeedback';
import { QuestLogList } from './questLog';
import { itemTitle } from './itemText';
import { acceptedSaid, freeFacingLine, objectiveCount, questTitle, returnLine, turnInSaid } from './questText';
import { QuestTracker } from './questTracker';
import { pathName, pointsToSpendLine, roleName } from './talentText';
import { TalentWindow } from './talentWindow';
import type { TalentWindowState } from './talentWindow';
import type { TrackedQuest } from './questTracker';
import { CastBar, OwnFrame, ShadeFrame, TargetFrame, channelTiming } from './unitFrames';
import type { FramedEntity, OwnFrameState } from './unitFrames';
import { WearNotice } from './wearNotice';

/**
 * The in-game HUD, DOM over the WebGL canvas so `agent-browser snapshot` and assistive technology
 * see it. On a mouse: the player's own frame top left with the dreamers near them under it, the target's
 * top center, the small map top right with the world clock under it, the belt at the bottom center (the
 * Health and Spirit lanterns, Balance, slot 1, five slots for the places of the bar in use, Walk, and the
 * level bar), the menu bottom right, the quests held under the clock, and the chat bottom left. The
 * player's own windows open at the right, and the panel of whoever they talk to at the left.
 * On a finger: one strip of frames along the top with the chat's icon and ≡, the small map right of it with
 * the clock under it, the dreamers near and the quests held under the strip, the stick under the left thumb,
 * slot 1 and the ability slots in an arc under the right one, and between the two Balance, the level bar, and
 * the chat's newest lines. Under the target frame, a line
 * says each count of a quest that moves, and a banner each quest taken on, done, or turned in,
 * each level risen, and each place the player comes to.
 *
 * The menu opens windows. A mouse may keep several open, the newest on top, and a finger one at a time. The
 * big map stands in the middle, between what is at the left and at the right.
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
  onDropCoins: (amount: number) => void;
  onUseItem: (itemId: string) => void;
  onSell: (itemId: string) => void;
  onPutInChest: (itemId: string, at?: ChestPlace) => void;
  onTakeFromChest: (itemId: string, place?: number) => void;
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
  /** A press on the frame of a dreamer near the player. */
  onPressNearby: (entityId: string) => void;
  onClearTarget: () => void;
  /** A press on Share under a quest in the Quest log. */
  onShareQuest: (questId: QuestOrBountyId) => void;
  /** A quest given up, on the card the Quest log's Give up opens. */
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
  /** What a finger's stick tells of the thumb on it. */
  stick: ThumbStickCallbacks;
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

export type HUDWindowId = 'players' | 'character' | 'talents' | 'quests' | 'map' | 'emotes';

/**
 * The keys that open and close each window a key opens, the first named in its menu button's tip:
 * the Character window on Diablo's C and I, the Players window on O, Talents on N, the Quest log on L,
 * and the big map on M. The Emotes window has none, since only a finger's sheet opens it.
 */
export const WINDOW_KEYS: Readonly<Record<Exclude<HUDWindowId, 'emotes'>, readonly [string, ...string[]]>> = {
  players: ['o'],
  character: ['c', 'i'],
  talents: ['n'],
  quests: ['l'],
  map: ['m'],
};

/** Where the world clock stands and where the player stands in it, for the plate under the small map. */
export interface HUDClock {
  worldSeconds: number | undefined;
  place: string | undefined;
}

/**
 * The right thumb's corner box, in px, and where a finger's buttons lie in it: slot 1 in the corner, 2 to 6
 * on an arc round it, the pickup left of the arc's end with the next target over it, and the gaze lock
 * left of the pickup. All but slot 1 are `orb` px wide.
 */
const THUMB = {
  width: 282,
  height: 200,
  act: { x: 242, y: 158 },
  nextTarget: { x: 83, y: 122 },
  pickup: { x: 83, y: 176 },
  lock: { x: 30, y: 176 },
  orb: 46,
  radius: 106,
  firstDegrees: 83,
  stepDegrees: 26.25,
} as const;

/** The keys of the slots for abilities, after slot 1's. */
const ABILITY_KEYS = [2, 3, 4, 5, 6] as const;

/** The gap a finger's small map keeps on its left, in px. */
const MAP_GAP = 8;

/**
 * How far in from the screen's edge the parts of a mouse's HUD stand, in px, and the gap kept between a
 * window, a carrier's panel, and what stands beside or over them, mirroring `hud.css`. The belt reaches
 * lower, and a window's ✕ stands past its corner.
 */
const PANELS = { edge: 16, gap: 12 } as const;

/** How far above the screen's foot everything at the right ends in a window too narrow for the menu beside the belt, in px, mirroring `hud.css`: the room round the menu, unscaled, plus the scaled belt with the menu above it. */
const OVER_MENU = { fixed: 30, scaled: 184 } as const;

/**
 * What a mouse's HUD needs of the window, in px, mirroring `hud.css`. Across: the edge and an 8 px
 * gap on each side, unscaled, plus the scaled width of the belt with its lanterns, which is wider than
 * the top row's two own frames round a target frame squeezed to its portrait and a short name. Down:
 * the top edge, 30 px round the menu, and a 160 px panel, unscaled, plus the scaled band above the
 * panels (96 px) and the belt with the menu above it (184 px). A trader's banner, purse, tabs, and
 * repair take nearly all of such a panel, and his wares scroll in the strip left.
 */
const FIT = {
  across: { fixed: 2 * (PANELS.edge + 8), scaled: 784 },
  down: { fixed: PANELS.edge + OVER_MENU.fixed + 160, scaled: 96 + OVER_MENU.scaled },
} as const;

/** How wide each window stands on a mouse, in px, the big map at the most. The Emotes window opens on a finger alone. */
const WINDOW_WIDTHS: Readonly<Record<HUDWindowId, number>> = { players: 300, character: 456, talents: 676, quests: 452, map: 1040, emotes: 300 };

/** How wide a carrier's panel stands on a mouse, in px, by the carrier's service. */
const PANEL_WIDTHS: Readonly<Record<Service, number>> = {
  fighterMaster: 560,
  healerMaster: 560,
  mysticMaster: 560,
  shopkeeper: 416,
  bountyBoard: 462,
  smith: 416,
  market: 416,
  chest: 456,
};

/** Under this much room, in px, a mouse's carrier's panel leaves out their portrait and takes a finger's closer rows (`hud--panel-low`), so a quest's story still shows over what it asks. */
const LOW_PANEL_ROOM = 440;

/** What a panel's width is told from. */
type PanelCarrier = Pick<ServiceCarrier, 'service'>;

/** A carrier with no service gives quests and a land's bounties, in rows as wide as the board's. */
function panelWidth({ service }: PanelCarrier): number {
  return PANEL_WIDTHS[service ?? 'bountyBoard'];
}

/** The windows that stand beside the Character window while it is open, where the window has room for both. */
const BESIDE_CHARACTER = ['players', 'talents', 'quests'] as const;

/** How wide the column down a mouse's right edge is, in px before the HUD's scale, which the clock, the quest tracker, and the menu share (`--hud-column-width` in `hud.css`). */
const COLUMN_WIDTH = 265;

/** How wide a mouse's window is at the most, in px, where the big map takes that column's room as well, since it is too narrow for the map between two of them. */
const MAP_OVER_COLUMN = 1240;

/**
 * How far down the small map and then the clock push what stands under them in that column, in px before the
 * HUD's scale and with the gap under each, mirroring `hud.css` (`--hud-map-room` and `--hud-under-clock`), and
 * the least the quests keep under them, their heading and a quest of two lines.
 */
const COLUMN_HEIGHTS = { map: 190, clock: 64, quests: 100 } as const;

/**
 * What the column under a mouse's target frame needs each side of the window's middle, in px, mirroring
 * `hud.css`: half the 294 px target frame, scaled with the HUD, and an unscaled gap before what stands
 * at the edge there.
 */
const UNDER_TARGET = { half: 294 / 2, gap: 8 } as const;

/**
 * The least width, in px, that what stands over the world at the top needs between the open windows, the
 * quest tracker, and an open carrier's panel to stand there rather than over them: the fallen notice, and
 * the column under the target frame.
 */
const LEAST_BETWEEN = 320;

/** What a prompt under the target frame keeps clear below it, in px before the HUD's scale, mirroring `hud.css`. */
const PROMPT_GAP = 8;

/** What the fallen notice keeps clear of beside them, in px before the HUD's scale, mirroring `hud.css`: the player's own frame and the clock. */
const FALLEN_NOTICE = { ownFrame: 280, clock: COLUMN_WIDTH + 8 } as const;

/**
 * Where the list of the dreamers near the player starts on a mouse, in px before the HUD's scale from the
 * top edge on: alone, or under the Shade's frame, and how tall its heading stands with the gap under it. All
 * mirror `hud.css`.
 */
const NEARBY = { top: 100, underShade: 156, heading: 28 } as const;

/** How tall a mouse's closed chat stands at the most, in px, and how far above the screen's foot it does in a window up to `upTo` px wide, over the belt, mirroring `hud.css`. In a wider one it stands at the edge. */
const CLOSED_CHAT = { height: 140, overBelt: { upTo: 1363, fixed: 18, scaled: 126 } } as const;

/** How far above the screen's foot a mouse's windows and the quest list end in a window wider than `CLOSED_CHAT.overBelt.upTo`, in px, mirroring `hud.css` (`--hud-windows-foot`). In a narrower one they end over the menu (`OVER_MENU`). */
const WINDOWS_FOOT = 168;

/** How wide what stands at the left is that a mouse's windows at the right can reach, in px, mirroring `hud.css`: the closed chat over the belt, and the Shade's frame, before the HUD's scale. */
const AT_LEFT = { chat: 330, shadeFrame: 170 } as const;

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
 * A clip for a part of the HUD, which `box` holds on the page, that keeps the whole page but `holes`.
 * A clip is laid in the part's own box before its transform, so each rect is taken back through the
 * part's scale.
 */
function holeClip(part: HTMLElement, box: PageRect, page: PageRect, holes: readonly PageRect[]): string {
  const scale = part.offsetWidth > 0 ? box.width / part.offsetWidth : 1;
  const local = (pixels: number): number => Math.round(pixels / scale);
  const outline = ({ left, top, width, height }: PageRect): string =>
    `M ${local(left - box.left)} ${local(top - box.top)} h ${local(width)} v ${local(height)} h ${-local(width)} Z`;
  return `path(evenodd, '${[page, ...holes].map(outline).join(' ')}')`;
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

/** Gives the node the colors a nightmare's name takes in the world by its level against the player's, as `--hud-con-*`. */
function paintLevelColors(node: HTMLElement): void {
  for (const con of CON_COLORS) node.style.setProperty(`--hud-con-${con}`, LEVEL_COLORS[con]);
}

/** Gives the node the color of each band of a Health bar as `--hud-health-*`, the color a bar in the world takes in it. */
function paintHealthColors(node: HTMLElement): void {
  for (const condition of CONDITIONS) node.style.setProperty(`--hud-health-${condition}`, HEALTH_COLORS[condition]);
}

/** Gives the node every `--hud-*` color the HUD borrows from the world, so a part standing outside the HUD's root draws in the same palette. */
export function paintHudPalette(node: HTMLElement): void {
  paintEffectColors(node);
  paintRarityColors(node);
  paintQuestColors(node);
  paintLevelColors(node);
  paintHealthColors(node);
}

export class GameHUD {
  readonly root: HTMLElement;
  readonly chatInput: HTMLTextAreaElement;
  /** The place each portrait is drawn in, on the canvas under it: each frame's circle, and the Character window's body. A carrier's panel holds its own (`ServicePanel.portrait`). */
  readonly portraits: Record<Exclude<LivePortraitSlot, 'carrier'>, HTMLElement>;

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
  /** A mouse's Walk. On a finger, the push of the stick sets the pace. */
  private readonly walk: HTMLButtonElement | undefined;
  /** A finger's stick. */
  private readonly stick: ThumbStick | undefined;
  private readonly gazeLock: GazeLockButton;
  private readonly levelBar = new LevelBar();
  private readonly smallMap: SmallMap;
  private readonly map: MapWindow;
  /** Whether the player keeps the small map on the screen. */
  private smallMapWanted = true;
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
  /** The dreamers near the player, under both. */
  readonly nearby: NearbyFrames;
  /** The player's own channel, named, above the belt. */
  private readonly ownCast = new CastBar('channel');
  /** World of Warcraft's red screen edge, pulsing while the player's Health is low, under every other part. */
  private readonly lowHealthEdge = element('div', { className: 'hud-low-health hidden', attributes: { 'aria-hidden': 'true' } });
  /** Its holes over the portraits, which the scene draws on the canvas under it. */
  private readonly lowHealthHoles = new PortraitHoles(this.lowHealthEdge);
  /** The points left to spend, gold on each part that opens Talents: its menu button, and a finger's ≡ and its Talents entry. */
  private readonly talentBadges: HTMLElement[] = [];
  private shownTalentPoints = 0;
  /** The anvil on each part that opens the Character window while a worn piece is worn out or nearly so: its menu button, and a finger's ≡ and its Character entry. */
  private readonly wearBadges: HTMLElement[] = [];
  /** What is left of the most worn piece worn, in percent. */
  private leastCondition = 100;
  private readonly wearNotice = new WearNotice();
  private readonly reducedMotion = prefersReducedMotion();
  private readonly quests: QuestLogList;
  /** What a press on Give up in the Quest log asks, over the windows. */
  private readonly giveUpCard: GiveUpCard;
  private readonly emotes: EmoteGrid;
  private readonly tracker: QuestTracker;
  private readonly questFeedback = new QuestFeedback();
  /** Under the target frame: what `standUnderTarget` puts there, then the quest line and the banner, which stand under it while it shows. */
  private readonly underTarget: HTMLElement;
  /** What the quest line and the banner give way to: a shared quest's prompt, and the fallen notice. */
  private prompt: HTMLElement | undefined;
  private fallenNotice: HTMLElement | undefined;
  /** Whether the player lay fallen as last said. */
  private fallen = false;
  /** The menu's buttons that open each window, lit while it is open. */
  private readonly windowToggles = new Map<HUDWindowId, HTMLButtonElement>();
  /** The open windows, the newest last. */
  private readonly openWindows: HUDWindowId[] = [];
  /** How wide the carrier's panel open at the left is, or `undefined` with none open. */
  private openPanelWidth: number | undefined;
  /** What an on-screen keyboard leaves of the page in view, or `undefined` while none is up. */
  private keyboard: KeyboardInset | undefined;
  private viewportWidth = Number.POSITIVE_INFINITY;
  private viewportHeight = Number.POSITIVE_INFINITY;
  private scale = 1;
  private readonly sheet: HTMLElement | undefined;
  private readonly sheetToggle: HTMLButtonElement | undefined;
  /** What covers the play field whatever is open, beside the windows, the sheet, and the chat. */
  private readonly fixedOccluders: HTMLElement[];
  /** The parts every window stands over: the frames, the dreamers near, the small map, the clock, the tracker, the belt or a finger's stick and slots, the menu, the chat but a mouse's open one, and a carrier's panel. */
  private readonly underWindows: HTMLElement[];
  /** The carrier's panel the HUD holds (`standCarrierPanel`). */
  private carrierPanel: HTMLElement | undefined;
  /** As tall as a mouse's carrier's panel may stand, whatever holds it lower (`hud.css`), and drawn as nothing. */
  private readonly panelRoom = element('div', { className: 'hud-panel-room', attributes: { 'aria-hidden': 'true' } });
  /**
   * Places the tracker again as a window or a carrier's panel takes another height, whatever gave it
   * one: another tab, what it holds, or the frames over it that cap it. They stand at the screen's foot,
   * so the taller one stands, the higher it reaches. As the panel's room changes, it says anew whether that is low.
   */
  private readonly heightWatch = new ResizeObserver(() => {
    this.root.classList.toggle('hud--panel-low', !this.coarse && this.panelRoom.offsetHeight < LOW_PANEL_ROOM);
    this.placeTracker();
  });
  /** The clip each part under a portrait of the windows and the panel has, cut round it (`openHoles`). */
  private readonly holeClips = new Map<HTMLElement, string>();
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
    this.nearby = new NearbyFrames((entityId) => callbacks.onPressNearby(entityId), this.coarse);
    this.character = new CharacterWindow(
      callbacks,
      this.coarse,
      () => this.closeWindow('character', true),
      () => {
        this.forgetHover(this.character.card.root);
        this.forgetHover(this.character.amountCard.root);
      },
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
      className: 'fantasy-plate hud-clock',
      children: [this.clockPlace, element('span', { className: 'hud-clock__time', children: [this.clockGlyph, this.clockTime] })],
    });
    // One painter for both maps, which so share the lands' pictures and the cloud.
    const painter = new MapPainter();
    this.smallMap = new SmallMap(painter, this.coarse, () => this.toggleWindow('map'));
    this.map = new MapWindow(painter, this.coarse, () => this.closeWindow('map', true), now, options.signal);
    this.balance = new BalanceMeter();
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
    this.gazeLock = new GazeLockButton(() => callbacks.onToggleGazeLock(), this.coarse);

    this.chat = new ChatPane(
      {
        onSubmit: (text) => callbacks.onSubmitChat(text),
        onFocusChange: (focused) => callbacks.onChatFocusChange(focused),
        onOpenChange: () => this.placeTyping(),
      },
      options.tables,
      options.locale,
      this.coarse,
      now,
      options.signal,
    );
    this.chatInput = this.chat.input;

    this.players = new PlayersList(
      (name) => callbacks.onPressPlayer(name),
      () => callbacks.onPressOwnFrame(),
    );
    this.quests = new QuestLogList(
      (questId) => callbacks.onShareQuest(questId),
      // The root's listener has taken the keyboard from a button a pointer pressed, so one still holding it was pressed by a key.
      (held) => this.giveUpCard.ask(held, this.windows.quests.root.contains(document.activeElement)),
      (carrierId) => callbacks.carrierName(carrierId),
      () => this.windows.quests.close.focus(),
    );
    this.giveUpCard = new GiveUpCard(
      (questId) => callbacks.onAbandonQuest(questId),
      (questId, focused) => {
        this.forgetHover(this.giveUpCard.root);
        if (focused && this.isWindowOpen('quests')) this.quests.focusGiveUp(questId);
      },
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
      quests: new HUDWindow(t('Quest log'), () => this.closeWindow('quests', true), this.quests.nodes),
      map: this.map.window,
      emotes: new HUDWindow(t('Emotes'), () => this.closeWindow('emotes', true), [this.emotes.root]),
    };
    this.windows.players.root.classList.add('hud-window--players');
    this.windows.quests.root.classList.add('hud-window--quests');
    this.windows.emotes.root.classList.add('hud-window--emotes');

    let layout: HTMLElement[];
    if (this.coarse) {
      this.globes = undefined;
      this.walk = undefined;
      this.stick = new ThumbStick(callbacks.stick);
      const sheetButton = (label: string, art: HUDGlyph, onPress: () => void, badge?: HTMLElement): HTMLButtonElement => {
        const node = element('button', {
          className: 'fantasy-button hud-sheet__item',
          attributes: { type: 'button' },
          children: [glyph(art), element('span', { text: label }), ...(badge === undefined ? [] : [badge])],
        });
        node.addEventListener('click', onPress);
        return node;
      };
      const sheet = element('nav', {
        className: 'fantasy-panel fantasy-panel--raised hud-sheet hidden',
        attributes: { 'aria-label': t('Menu') },
        children: [
          sheetButton(t('Players'), HUD_ICONS.players, () => this.openWindow('players', true)),
          sheetButton(t('Character'), HUD_ICONS.character, () => this.openWindow('character', true), this.wearBadge()),
          sheetButton(t('Talents'), HUD_ICONS.talents, () => this.openWindow('talents', true), this.talentBadge()),
          sheetButton(t('Quest log'), HUD_ICONS.quests, () => this.openWindow('quests', true)),
          sheetButton(t('Emotes'), HUD_ICONS.emotes, () => this.openWindow('emotes', true)),
          sheetButton(t('Map'), HUD_ICONS.map, () => this.openWindow('map', true)),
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
      this.sheetToggle.append(this.talentBadge(), this.wearBadge());
      const nextTarget = nextTargetButton(() => callbacks.onNextTarget());
      const pickup = pickupButton(() => callbacks.onPickUp());
      const strip = element('div', {
        className: 'hud-strip',
        children: [this.ownFrame.root, this.targetFrame.root, element('span', { className: 'hud-strip__spacer' }), this.chat.toggle!, this.sheetToggle],
      });
      const thumb = element('div', {
        className: 'hud-thumb',
        children: [
          placeOnThumb(this.slotOne.root, THUMB.act),
          ...this.emptySlots.map((slot, index) => placeOnArc(slot, index)),
          placeOnThumb(nextTarget, THUMB.nextTarget),
          placeOnThumb(pickup, THUMB.pickup),
          placeOnThumb(this.gazeLock.root, THUMB.lock),
        ],
      });
      for (const underThumb of [thumb, this.nearby.root, this.smallMap.root]) actsOnLift(underThumb);
      layout = [
        // Under the dreamers near, whose frames may reach over the square a thumb lands in.
        this.stick.root,
        strip,
        this.smallMap.root,
        this.clock,
        this.shadeFrame.root,
        this.nearby.root,
        this.sheet,
        this.tracker.root,
        this.ownCast.root,
        this.balance.root,
        this.levelBar.root,
        thumb,
        this.chat.root,
      ];
      this.fixedOccluders = [
        this.ownFrame.root,
        this.ownFrame.effects.root,
        this.ownFrame.timed.root,
        this.targetFrame.root,
        this.targetFrame.effects.root,
        this.targetFrame.timed.root,
        this.targetFrame.cast.root,
        this.targetFrame.targetOfTarget.root,
        this.ownCast.root,
        this.clock,
        this.sheetToggle,
        this.balance.root,
        this.levelBar.root,
        this.stick.root,
        this.slotOne.root,
        nextTarget,
        pickup,
        this.gazeLock.root,
      ];
      this.trackHover(strip, this.clock, thumb, this.stick.root, this.sheet, this.tracker.root, this.balance.root, this.levelBar.root);
    } else {
      this.sheet = undefined;
      this.sheetToggle = undefined;
      this.stick = undefined;
      this.walk = walkButton(() => callbacks.onToggleWalk());
      this.globes = { health: new PoolGlobe('health', t('Health')), spirit: new PoolGlobe('spirit', t('Spirit')) };
      const slots = element('div', {
        className: 'hud-slots',
        children: [this.slotOne.root, ...this.emptySlots, this.gazeLock.root, this.walk],
      });
      const panel = element('div', {
        className: 'hud-belt__panel',
        children: [this.ownCast.root, this.balance.root, slots, this.levelBar.root],
      });
      const menuButton = (id: keyof typeof WINDOW_KEYS, label: string, art: HUDGlyph): HTMLButtonElement => {
        const key = WINDOW_KEYS[id][0].toUpperCase();
        const node = setTip(
          iconButton(label, glyph(art), () => this.toggleWindow(id), { className: 'hud-menu__item' }),
          () => ({ title: label, aside: key, lines: this.badgeLines(id) }),
        );
        node.append(element('span', { className: 'hud-menu__key', text: key, attributes: { 'aria-hidden': 'true' } }));
        if (id === 'talents') node.append(this.talentBadge());
        if (id === 'character') node.append(this.wearBadge());
        node.setAttribute('aria-pressed', 'false');
        this.windowToggles.set(id, node);
        return node;
      };
      const menu = element('nav', {
        className: 'fantasy-panel fantasy-panel--raised hud-menu',
        attributes: { 'aria-label': t('Menu') },
        children: [
          menuButton('players', t('Players'), HUD_ICONS.players),
          menuButton('character', t('Character'), HUD_ICONS.character),
          menuButton('talents', t('Talents'), HUD_ICONS.talents),
          menuButton('quests', t('Quest log'), HUD_ICONS.quests),
          menuButton('map', t('Map'), HUD_ICONS.map),
          setTip(iconButton(t('Settings'), glyph(HUD_ICONS.settings), () => this.openSettings(), { className: 'hud-menu__item' })),
        ],
      });
      const belt = element('div', { className: 'hud-belt', children: [this.globes.health.root, panel, this.globes.spirit.root] });
      layout = [
        this.ownFrame.root,
        this.shadeFrame.root,
        this.nearby.root,
        this.targetFrame.root,
        this.smallMap.root,
        this.clock,
        this.tracker.root,
        belt,
        menu,
        this.chat.root,
      ];
      this.fixedOccluders = [
        this.ownFrame.root,
        this.ownFrame.effects.root,
        this.ownFrame.timed.root,
        this.targetFrame.root,
        this.targetFrame.effects.root,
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
      this.trackHover(this.ownFrame.root, this.targetFrame.root, this.clock, this.tracker.root, belt, menu, this.chat.root);
    }
    this.trackHover(
      this.windows.players.root,
      this.windows.character.root,
      this.windows.talents.root,
      this.windows.quests.root,
      this.windows.map.root,
      this.windows.emotes.root,
      this.character.card.root,
      this.character.amountCard.root,
      this.talents.card.root,
      this.giveUpCard.root,
      this.shadeFrame.root,
      this.nearby.root,
      this.smallMap.root,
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
        this.windows.map.root,
        this.windows.emotes.root,
        this.wearNotice.root,
        this.character.card.root,
        this.character.amountCard.root,
        this.talents.card.root,
        this.giveUpCard.root,
        this.character.notice,
        this.character.ghost,
        this.placer.notice,
        this.placer.ghost,
      ],
    });
    this.tooltip = new HUDTooltip(this.root, now, options.signal, (pointerId) => this.placer.carries(pointerId));
    if (!this.coarse) {
      this.root.append(this.panelRoom);
      this.heightWatch.observe(this.panelRoom);
    }
    for (const { root } of Object.values(this.windows)) this.heightWatch.observe(root);
    options.signal.addEventListener('abort', () => this.heightWatch.disconnect());
    this.root.append(this.tooltip.root, ...this.tooltip.besideRoots);
    this.root.style.setProperty('--hud-thumb-width', `${THUMB.width}px`);
    this.root.style.setProperty('--hud-thumb-height', `${THUMB.height}px`);
    this.root.style.setProperty('--hud-map-ring', `${this.smallMap.ring}px`);
    if (this.coarse) {
      const mapColumn = this.smallMap.ring + MAP_GAP;
      const slots = ABILITY_KEYS.map((_, index) => arcPoint(index));
      const besideMap = slots.filter(({ x }) => x - THUMB.orb / 2 < THUMB.width - mapColumn);
      this.root.style.setProperty('--hud-map-column', `${mapColumn}px`);
      this.root.style.setProperty('--hud-orb', `${THUMB.orb}px`);
      // How far left the slots reach, and how far down the box they begin beside the map's column, where the tracker stands.
      this.root.style.setProperty('--hud-arc-across', `${THUMB.width - Math.min(...slots.map(({ x }) => x)) + THUMB.orb / 2}px`);
      this.root.style.setProperty('--hud-arc-top', `${Math.min(...besideMap.map(({ y }) => y)) - THUMB.orb / 2}px`);
      this.root.style.setProperty('--hud-stick-zone', `${STICK_ZONE}px`);
    }
    if (!this.coarse) {
      this.root.style.setProperty('--hud-beside-character', `${WINDOW_WIDTHS.character + PANELS.gap}px`);
      for (const [id, window] of Object.entries(this.windows) as [HUDWindowId, HUDWindow][]) {
        window.root.style.setProperty('--hud-window-width', `${WINDOW_WIDTHS[id]}px`);
      }
    }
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

  /** What covers the play field now: the frames, the dreamers near, the small map, the belt or a finger's stick and slots, the quest tracker, and whatever window, card, sheet, or chat is open. */
  get occluders(): HTMLElement[] {
    return [
      ...this.fixedOccluders,
      this.smallMap.root,
      this.tracker.root,
      // A mouse's ability slots lie within the belt's panel.
      ...(this.coarse ? this.abilityPlaces : []),
      ...this.chat.occluders,
      this.windows.players.root,
      this.windows.character.root,
      this.windows.talents.root,
      this.windows.quests.root,
      this.windows.map.root,
      this.windows.emotes.root,
      this.wearNotice.root,
      this.character.card.root,
      this.character.amountCard.root,
      this.talents.card.root,
      this.giveUpCard.root,
      this.shadeFrame.root,
      this.nearby.root,
      ...(this.sheet === undefined ? [] : [this.sheet]),
    ];
  }

  get chatOpen(): boolean {
    return this.chat.isOpen;
  }

  /**
   * Stands a prompt at the head of the column under the target frame, which scales with the HUD and
   * stands over the windows and a carrier's panel. On a mouse the line and the banner show under it as far
   * as the column has the height, and else wait until it is answered, as they do on a finger (`roomToSay`).
   */
  standUnderTarget(prompt: HTMLElement): void {
    this.underTarget.prepend(prompt);
    this.prompt = prompt;
  }

  /** Whether nothing is said over the world now: while the fallen notice stands, and on a finger while the menu, a window, a carrier's panel, or a shared quest's prompt is open. */
  private get saysNothing(): boolean {
    const shows = (part: HTMLElement | undefined): boolean => part !== undefined && !isHidden(part);
    return shows(this.fallenNotice) || (this.coarse && (this.covered || shows(this.sheet) || shows(this.prompt)));
  }

  /**
   * How tall what is said under the target frame may stand now, in px before the HUD's scale. A prompt
   * counts at its whole height, since something said below it while the column is short squeezes it.
   */
  private get roomToSay(): number {
    if (this.saysNothing) return 0;
    if (this.prompt === undefined || isHidden(this.prompt)) return Infinity;
    const asks = this.prompt.querySelector('.fantasy-scroll');
    const cut = asks === null ? 0 : asks.scrollHeight - asks.clientHeight;
    return Math.max(0, this.underTarget.clientHeight - this.prompt.offsetHeight - cut - PROMPT_GAP);
  }

  /** Stands the fallen notice at the top, in the target frame's place, clear of the player's own frame and, where there is room, of the open windows and a carrier's panel. */
  standFallenNotice(notice: HTMLElement): void {
    this.root.append(notice);
    this.fallenNotice = notice;
  }

  /**
   * Stands a carrier's panel among the HUD's parts, in the place and stacking `hud.css` gives it, so the prompt,
   * the line, and the banner under the target frame stand over it. A press on its buttons hands the
   * keyboard back to the world, as on every HUD part, and one on an item of the chest is the Character
   * window's.
   */
  standCarrierPanel(panel: HTMLElement): void {
    this.root.append(panel);
    this.underWindows.push(panel);
    this.carrierPanel = panel;
    this.character.takePresses(panel);
    this.heightWatch.observe(panel);
  }

  /** A mouse's HUD shrinks evenly to fit a window too small for it. A finger's layout keeps its size. */
  setViewport(width: number, height: number): void {
    this.viewportHeight = height;
    if (!this.coarse) {
      this.viewportWidth = width;
      this.scale = hudScale(width, height);
      this.root.style.setProperty('--hud-scale', String(this.scale));
      this.placePanels();
    }
    this.tracker.fit();
  }

  /** What an on-screen keyboard leaves of the page in view, `undefined` once it is gone. */
  setKeyboard(inset: KeyboardInset | undefined): void {
    this.keyboard = inset;
    if (inset !== undefined) {
      this.root.style.setProperty('--hud-hidden-foot', `${inset.hiddenFoot}px`);
      this.root.style.setProperty('--hud-seen-height', `${inset.seenHeight}px`);
    }
    this.placeTyping();
  }

  /**
   * While a finger's keyboard is up under the open chat, the chat stands on it alone (`hud--typing`). A
   * browser that never says the keyboard went keeps nothing hidden once the chat is closed. The stick
   * hides too, so it lets go of a thumb on it. A walk a thumb left under way goes on, as every walk
   * does while the player types.
   */
  private placeTyping(): void {
    const typing = this.keyboard !== undefined && this.chat.isOpen;
    if (typing === this.root.classList.contains('hud--typing')) return;
    this.root.classList.toggle('hud--typing', typing);
    if (typing) this.letGoOfStick();
    // Its two newest rows are all it shows there.
    if (typing) this.chat.scrollToNewest();
  }

  /**
   * Whose panel is open at the left, `undefined` for none. The player's windows that fit beside it on a
   * mouse stay at the right, and the others close as it opens, as a finger's windows all do. What a
   * window opening does to the panel is the shell's to decide (`onWindowOpened`).
   */
  setCarrierPanelOpen(carrier: PanelCarrier | undefined): void {
    const width = carrier === undefined ? undefined : panelWidth(carrier);
    if (width === this.openPanelWidth) return;
    this.openPanelWidth = width;
    if (width !== undefined && !this.coarse) this.root.style.setProperty('--hud-panel-width', `${width}px`);
    this.placePanels();
  }

  /**
   * Whether a window and a carrier's panel fit side by side: on a mouse, in a window as wide as both,
   * the gap between them, and the edge each side. It is told from the widths alone, so it says the same
   * of a panel hidden for the moment. The big map, which stands in the middle, takes turns with every panel.
   */
  fitsBeside(id: HUDWindowId, carrier: PanelCarrier): boolean {
    return this.fitsBesideWidth(id, panelWidth(carrier));
  }

  private fitsBesideWidth(id: HUDWindowId, width: number): boolean {
    return !this.coarse && id !== 'map' && 2 * PANELS.edge + WINDOW_WIDTHS[id] + PANELS.gap + width <= this.viewportWidth;
  }

  /** Closes the windows that no longer fit beside the open carrier's panel, and places the rest. */
  private placePanels(): void {
    const width = this.openPanelWidth;
    if (width !== undefined) for (const id of [...this.openWindows]) if (!this.fitsBesideWidth(id, width)) this.closeWindow(id);
    this.placeWindows();
  }

  /**
   * On a mouse the Players window, Talents, and the Quest log stand beside the Character window while
   * it is open, where the window has room for both and the open carrier's panel: the edge each side,
   * the gaps, and the widths. Windows that share a place stack with the newer over the older.
   *
   * It also marks what they reach at the left (`AT_LEFT`). The closed chat, where it stands over the
   * belt, hides under a carrier's panel or a window that reaches it, as the big map always does. Windows
   * that reach the Shade's frame end under that.
   */
  private placeWindows(): void {
    const panel = this.openPanelWidth === undefined ? 0 : PANELS.gap + this.openPanelWidth;
    const character = this.openWindows.includes('character');
    for (const id of BESIDE_CHARACTER) {
      const across = 2 * PANELS.edge + WINDOW_WIDTHS.character + PANELS.gap + WINDOW_WIDTHS[id] + panel;
      this.windows[id].root.classList.toggle('hud-window--beside', !this.coarse && character && across <= this.viewportWidth);
    }
    const leftOfWindows = this.windowsReach === 0 ? Infinity : this.viewportWidth - 2 * PANELS.edge - this.windowsReach;
    this.root.classList.toggle('hud--chat-covered', this.panelReach > 0 || this.openWindows.includes('map') || leftOfWindows < AT_LEFT.chat);
    this.root.classList.toggle('hud--map-over-columns', this.mapOverColumns);
    this.root.classList.toggle('hud--windows-by-shade', this.mapOverColumns || leftOfWindows < AT_LEFT.shadeFrame * this.scale);
    this.placeTracker();
  }

  /** Whether a window or a carrier's panel is open, which on a finger's screen covers most of the world. */
  private get covered(): boolean {
    return this.openPanelWidth !== undefined || this.openWindows.length > 0;
  }

  /** Whether the big map is open on a mouse in a window too narrow for it between the columns at the left and at the right, which it then stands over. */
  private get mapOverColumns(): boolean {
    return !this.coarse && this.openWindows.includes('map') && this.viewportWidth <= MAP_OVER_COLUMN;
  }

  /**
   * How far down the column at a mouse's right edge is free, in px: to the highest window that reaches into
   * it, and to a carrier's panel that does. The big map is left out, since it stands clear of the column or
   * over the whole of it (`mapOverColumns`). The others stand at the screen's foot and are as tall as what
   * they hold.
   */
  private freeColumnFoot(): number {
    const inIt = this.openWindows.filter((id) => id !== 'map' && !this.isBesideCharacter(id)).map((id) => this.windows[id].root);
    if (this.carrierPanel !== undefined && this.panelReach > this.viewportWidth - 2 * PANELS.edge - COLUMN_WIDTH * this.scale) inIt.push(this.carrierPanel);
    return Math.min(...inIt.map(({ offsetTop }) => offsetTop));
  }

  /**
   * Whether the small map shows: where the player wants it, and on a mouse while nothing in the column
   * reaches up to it or to the clock under it, which moves up into its place. It gives way to the big map
   * over its column, and on a finger to any window or panel.
   */
  private placeSmallMap(columnFoot: number): boolean {
    const { map, clock } = COLUMN_HEIGHTS;
    const free = this.coarse ? !this.covered : !this.mapOverColumns && PANELS.edge + (map + clock) * this.scale <= columnFoot;
    const shown = this.smallMapWanted && free;
    setHidden(this.smallMap.root, !shown);
    if (!shown) this.forgetHover(this.smallMap.root);
    this.root.classList.toggle('hud--map-shown', shown);
    return shown;
  }

  /**
   * Whether the tracker has room to show, which on a mouse also settles whether its list shows. The list must
   * end over what reaches into its column (`columnFoot`), and in a low window it needs a few lines over the
   * menu. Where only the heading ends over it, the heading is left alone. A window too narrow for anything to
   * be said beside the tracker has no room for it, nor has one whose column the big map stands over, and on a
   * finger neither has a screen with a window or a panel open.
   */
  private fitTracker(columnFoot: number, mapShown: boolean): boolean {
    if (this.coarse) return !this.covered;
    if (this.mapOverColumns || !this.hasRoomBetween(0, COLUMN_WIDTH * this.scale)) return false;
    const menuTop = this.viewportHeight - OVER_MENU.fixed - OVER_MENU.scaled * this.scale;
    const { map, clock, quests } = COLUMN_HEIGHTS;
    const fits = (part: 'heading' | 'list'): boolean => this.tracker.footOf(part, this.scale) <= Math.min(columnFoot - PANELS.gap, menuTop);
    const listFoot = this.viewportWidth > CLOSED_CHAT.overBelt.upTo ? Math.min(menuTop, this.viewportHeight - WINDOWS_FOOT) : menuTop;
    // Over the menu alone, the list scrolls in what room there is.
    const listFits = columnFoot === Infinity ? PANELS.edge + ((mapShown ? map : 0) + clock + quests) * this.scale <= listFoot : fits('list');
    this.tracker.setHeadingAlone(!listFits);
    return listFits || fits('heading');
  }

  /** Whether, on a mouse, what stands over the world at the top has its least width (`LEAST_BETWEEN`) between what reaches in from the left and from the right, in px past the edges. */
  private hasRoomBetween(takenLeft: number, takenRight: number): boolean {
    return !this.coarse && this.viewportWidth - 2 * (PANELS.edge + UNDER_TARGET.gap) - takenLeft - takenRight >= LEAST_BETWEEN;
  }

  private isBesideCharacter(id: HUDWindowId): boolean {
    return this.windows[id].root.classList.contains('hud-window--beside');
  }

  /** How far past the edge a mouse's open window reaches, in px, the gap left of it included, 0 for the big map, which stands clear of the edge. */
  private windowReach(id: HUDWindowId): number {
    if (id === 'map') return 0;
    const beside = this.isBesideCharacter(id) ? WINDOW_WIDTHS.character + PANELS.gap : 0;
    return beside + WINDOW_WIDTHS[id] + PANELS.gap;
  }

  /** How far past the edge a mouse's windows at the right reach together, in px, the gap left of them included, 0 with none open. */
  private get windowsReach(): number {
    return this.coarse ? 0 : Math.max(0, ...this.openWindows.map((id) => this.windowReach(id)));
  }

  /** How far past the edge a mouse's carrier's panel at the left reaches, in px, the gap right of it included, 0 with none open. */
  private get panelReach(): number {
    return this.coarse || this.openPanelWidth === undefined ? 0 : this.openPanelWidth + PANELS.gap;
  }

  /**
   * On a mouse the small map, the clock, and the quest tracker stand in one column at the right edge. The
   * small map gives way first (`placeSmallMap`), but in a low window with nothing open, where the tracker does (`fitTracker`).
   *
   * The quest tracker stands under the clock on a mouse, and left of the small map and the clock on a
   * finger. A window at the right that reaches up to its list leaves it its heading alone, and one that
   * reaches the heading too hides it. A carrier's panel at the left that reaches as far as the column does
   * the same. On a finger any open window or panel hides it. It does not show with no quest held, nor while the Quest log, which
   * says the same, is open. Nor does it on a mouse while the big map stands over the column, or in a window
   * too narrow for anything to be said beside it.
   *
   * On a mouse the column under the target frame keeps clear of the panel at the left, the windows at the right,
   * and the small map and the tracker while they show. Where that leaves it no room under the target frame,
   * it stands in the middle of what they leave free. Where that is too narrow as well, the line and the
   * banners stand at its foot, over the windows, clear of every window's heading. A finger's wait until
   * neither a window, a panel, nor the menu is open (`roomToSay`), and take the tracker's place while they show (`hud.css`).
   *
   * The fallen notice moves between the panel and the windows by the same rule.
   */
  private placeTracker(): void {
    const [left, right] = [this.panelReach, this.windowsReach];
    const columnFoot = this.coarse ? Infinity : this.freeColumnFoot();
    const mapShown = this.placeSmallMap(columnFoot);
    const shown = !this.tracker.empty && !this.openWindows.includes('quests') && this.fitTracker(columnFoot, mapShown);
    const columnWidth = shown || mapShown ? COLUMN_WIDTH * this.scale : 0;
    const columnRoom =
      this.coarse || PANELS.edge + Math.max(left, right, columnWidth) + UNDER_TARGET.gap + UNDER_TARGET.half * this.scale <= this.viewportWidth / 2;
    this.root.style.setProperty('--hud-panel-beside', `${left}px`);
    this.root.style.setProperty('--hud-windows-beside', `${right}px`);
    const noticeRoom = this.hasRoomBetween(Math.max(left, FALLEN_NOTICE.ownFrame * this.scale), Math.max(right, FALLEN_NOTICE.clock * this.scale));
    this.root.classList.toggle('hud--notice-beside', noticeRoom);
    const appears = shown && isHidden(this.tracker.root);
    setHidden(this.tracker.root, !shown);
    if (appears) this.tracker.fit();
    this.root.classList.toggle('hud--tracker-shown', shown);
    const saidBetween = !columnRoom && this.hasRoomBetween(left, Math.max(right, columnWidth));
    this.root.classList.toggle('hud--said-between', saidBetween);
    this.root.classList.toggle('hud--said-at-foot', !columnRoom && !saidBetween);
  }

  get shown(): boolean {
    return !isHidden(this.root);
  }

  /** Keeps the small map in its corner or takes it away, as the player chose. The clock and the quests stand up into its place. */
  showSmallMap(wanted: boolean): void {
    this.smallMapWanted = wanted;
    this.placeTracker();
  }

  /** The tip of something of the world, over where it is drawn, or none (`HUDTooltip.showAt`). */
  showWorldTip(tip: Tip | undefined, box?: { left: number; top: number; width: number; height: number }): void {
    this.tooltip.showAt(tip, box);
  }

  /** Shows what a map says under a resting mouse or where a finger tapped it, in the one tip the world's things have too, or reports that no map says anything. */
  showMapTip(): boolean {
    const onBigMap = this.map.tip();
    const said = onBigMap ?? this.smallMap.tip();
    if (said === undefined) return false;
    this.tooltip.showAt(said.tip, said.box, onBigMap === undefined);
    return true;
  }

  /** Before the player stands in the world nothing of the HUD shows, and whatever was open closes. */
  setShown(shown: boolean): void {
    if (shown === !isHidden(this.root)) return;
    setHidden(this.root, !shown);
    if (!shown) {
      this.tooltip.hide();
      this.questFeedback.clear();
      this.wearNotice.hide();
      for (const id of [...this.openWindows]) this.closeWindow(id);
      this.placer.cancelCarry();
      this.letGoOfStick();
      this.setSheetOpen(false);
      this.slotOne.forget();
    }
    this.chat.setShown(shown);
    if (!shown) return;
    // Nothing of a hidden HUD can be measured.
    this.placeTracker();
    this.tracker.fit();
  }

  /** The player's own pools: Health at the share `health` on their own frame, with Spirit beside it on a finger's, the lanterns on a mouse, and Balance. */
  renderPools(energy: Energy, health: number): void {
    this.balance.render(energy.balanceCurrent, energy.balanceMax);
    this.ownFrame.renderPools(energy, health);
    this.globes?.health.render(energy.healthCurrent, energy.healthMax);
    this.globes?.spirit.render(energy.spiritCurrent, energy.spiritMax);
  }

  /** Walk lit while the player walks rather than runs. */
  renderWalk(walking: boolean): void {
    this.walk?.setAttribute('aria-pressed', String(walking));
  }

  /** Lets go of a thumb on the stick, whose walk ends with it. */
  letGoOfStick(): void {
    this.stick?.letGo();
  }

  /** Each frame, whether the walk a thumb left under way goes on. */
  followStick(locked: boolean): void {
    this.stick?.followLocked(locked);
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
    this.describeBadges();
  }

  /** Says on each part with a badge what the badges on it stand for, which are pictures alone. */
  private describeBadges(): void {
    const [talents, wear] = [this.badgeLines('talents'), this.badgeLines('character')];
    const said = new Map<HTMLElement, string[]>();
    for (const [badges, lines] of [
      [this.talentBadges, talents],
      [this.wearBadges, wear],
    ] as const) {
      for (const { parentElement: part } of badges) if (part !== null) said.set(part, [...(said.get(part) ?? []), ...lines]);
    }
    for (const [part, lines] of said) {
      if (lines.length === 0) part.removeAttribute('aria-description');
      else part.setAttribute('aria-description', lines.join('. '));
    }
  }

  /** What the badge on the parts that open the window stands for, while it shows. */
  private badgeLines(id: HUDWindowId): string[] {
    if (id === 'talents' && this.shownTalentPoints > 0) return [this.talentPointsLine()];
    if (id !== 'character' || !isNearlyWornOut(this.leastCondition)) return [];
    return [this.leastCondition === 0 ? t('Some of your gear is worn out') : t('Some of your gear is nearly worn out')];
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

  /** An anvil in a dark disc, hidden while nothing worn is worn out or nearly so. */
  private wearBadge(): HTMLElement {
    const badge = element('span', { className: 'hud-badge hud-badge--wear hidden', attributes: { 'aria-hidden': 'true' }, children: [glyph(HUD_ICONS.anvil)] });
    this.wearBadges.push(badge);
    return badge;
  }

  renderSelf(state: OwnFrameState): void {
    this.character.window.showHeading(state.name);
    this.ownFrame.render(state, this.now());
    this.ownCast.render(state.channel === undefined ? undefined : channelTiming(state.channel), this.now());
  }

  /** Closes the give-up card as the player falls, or its Give up would stand beside the fallen notice's own, which gives up something else. The wear notice of the fall before goes too. */
  renderFallen(fallen: boolean): void {
    if (fallen && !this.fallen) {
      this.giveUpCard.close();
      this.wearNotice.hide();
    }
    this.fallen = fallen;
  }

  /** The red screen edge, pulsing while the player stands with their Health at `LOW_HEALTH_EDGE_SHARE` or below. */
  renderLowHealth(healthShare: number | undefined, fallen: boolean): void {
    setHidden(this.lowHealthEdge, fallen || healthShare === undefined || healthShare > LOW_HEALTH_EDGE_SHARE);
  }

  /** Leaves the portraits open in the red screen edge while it shows, where this frame draws them. */
  openLowHealthEdge(canvas: PageRect, portraits: readonly PortraitPlace[]): void {
    if (!isHidden(this.lowHealthEdge)) this.lowHealthHoles.open(portraits, canvas);
  }

  /** The player's Shade's frame, under their own, while it stands and as it fades out falling. */
  renderShade(state: ShadeState | undefined): void {
    this.shadeFrame.render(state, this.now());
    this.placeUnderShade();
  }

  /** Marks the HUD while the Shade's frame shows, so a mouse's carrier's panel, and the windows that reach the left side, end under it. */
  private placeUnderShade(): void {
    this.root.classList.toggle('hud--shade-shown', !isHidden(this.shadeFrame.root));
  }

  /** Follows the dreamers near the player, each frame. */
  followNearby(view: NearbyView, nowMs: number): void {
    const shadeShown = !isHidden(this.shadeFrame.root);
    this.nearby.follow(view, { height: this.viewportHeight, shadeShown, listRoom: this.nearbyRoom(shadeShown) }, nowMs);
    if (isHidden(this.nearby.root)) this.forgetHover(this.nearby.root);
  }

  /** How tall the list of the dreamers near the player may stand on a mouse, in px before the HUD's scale, and be clear of the closed chat at its tallest, whatever it says now. The belt never reaches as far up as the chat, which stands beside it, or over it in a narrow window. */
  private nearbyRoom(shadeShown: boolean): number {
    const { height, overBelt } = CLOSED_CHAT;
    const chatFoot = this.viewportWidth <= overBelt.upTo ? overBelt.fixed + overBelt.scaled * this.scale : PANELS.edge;
    const free = this.viewportHeight - PANELS.edge - chatFoot - height - PANELS.gap;
    return free / this.scale - (shadeShown ? NEARBY.underShade : NEARBY.top) - NEARBY.heading;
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

  /** `people` is the player's, `undefined` for one this build does not know, and `situation` what a press on an item reads besides. */
  renderCharacter(inventory: Inventory, progression: ProgressionMessage, people: People | undefined, situation?: CharacterSituation): void {
    this.character.render(inventory, progression, people, situation);
    this.renderWear(Math.min(100, ...Object.values(inventory.equipped).map(itemCondition)));
  }

  /** Shows the anvil on each part that opens the Character window by the most worn piece worn, and takes the wear notice away once no piece is nearly worn out. */
  private renderWear(leastCondition: number): void {
    if (leastCondition === this.leastCondition) return;
    this.leastCondition = leastCondition;
    const marked = isNearlyWornOut(leastCondition);
    for (const badge of this.wearBadges) {
      setHidden(badge, !marked);
      badge.classList.toggle('hud-badge--worn-out', leastCondition === 0);
    }
    if (!marked) this.wearNotice.hide();
    this.describeBadges();
  }

  /** Says once what a fall wore out or nearly so, from the next tick with room for it: not where `saysNothing`, nor on a finger over a banner. */
  showGearWorn(worn: GearWorn): void {
    this.wearNotice.show(worn, this.now());
  }

  /** Shows a tab of the Character window. */
  showCharacterTab(tab: CharacterTab): void {
    this.character.showTab(tab);
  }

  /** The places in the Emotes window, as `emoteChoices` gives them for the player's own body and target. */
  renderEmotes(places: readonly EmotePlace[]): void {
    this.emotes.render(places);
  }

  /** `level` is the player's, which a bounty's experience is read against, and `role` the player's, which a set piece it pays is of. */
  renderQuests(quests: QuestLog, level: number, role: Role | undefined): void {
    const wallMs = this.wallNow();
    this.quests.render(quests, level, role, wallMs);
    this.giveUpCard.render(quests);
    if (this.tracker.render(quests, wallMs)) this.placeTracker();
  }

  /**
   * Says over the world what a quest taken on asks for, a line's count, that a quest held is done, or what
   * one turned in paid. The tracker puts a quest that moved at its top while it is held. For `freeFacing`
   * it says how to turn around and run.
   */
  showQuestNews(news: QuestNews): void {
    switch (news.kind) {
      case 'freeFacing':
        this.questFeedback.showHint(freeFacingLine(this.coarse), this.now());
        return;
      case 'accepted':
        this.tracker.moved(news.held.questId);
        this.questFeedback.showAccepted(acceptedSaid(news.held), this.now());
        return;
      case 'progress':
        this.tracker.moved(news.held.questId);
        this.questFeedback.showCount(objectiveCount(news.line), this.now());
        return;
      case 'done': {
        const { held } = news;
        this.tracker.moved(held.questId);
        this.questFeedback.showDone(
          {
            title: t('%@ complete', questTitle(heldQuest(held), held.definition)),
            returnTo: returnLine(held, (carrierId) => this.callbacks.carrierName(carrierId)),
          },
          this.now(),
        );
        return;
      }
      case 'turnedIn':
        this.questFeedback.showTurnIn(turnInSaid(news), this.now());
        return;
    }
  }

  /** Says over the world the name of the place the player came to, from the next tick on, once what is said before it has had its time. `onShown` is told as it shows. */
  showPlace(name: string, onShown: (atMs: number) => void): void {
    this.questFeedback.showPlace(name, onShown);
  }

  /** Takes away a place's name still waiting to be said. */
  dropPlace(): void {
    this.questFeedback.dropPlace();
  }

  /** Takes away a place's name that shows. */
  cutPlace(): void {
    this.questFeedback.cutPlace();
  }

  /** What the quest tracker says, in its order, and how it shows: at all, its list under the heading, and a finger's list folded to its first quest. */
  get questTracker(): { shown: boolean; listShown: boolean; folded: boolean; quests: readonly TrackedQuest[] } {
    const { listShown, folded, quests } = this.tracker;
    return { shown: !isHidden(this.root) && !isHidden(this.tracker.root), listShown, folded, quests };
  }

  /** The small map and the big one as last shown, each `undefined` while it does not show. */
  get paintedMaps(): { small: PaintedMap | undefined; big: PaintedMap | undefined } {
    return this.shown ? { small: this.smallMap.painted, big: this.map.painted } : { small: undefined, big: undefined };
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
   * opened after it covers the body, and so does a mouse's open chat, which stands over the windows.
   * `carrier`, the part of the carrier's portrait that shows, is cut out of what stands under the
   * panel the same way, which leaves its own circle open. No window reaches under the panel.
   */
  openHoles(body: PageRect, carrier: PageRect): void {
    const characterAt = this.openWindows.indexOf('character');
    const chatOver = !this.coarse && this.chat.isOpen;
    const standing = this.underWindows.filter((part) => !chatOver || part !== this.chat.root);
    const underCharacter = characterAt < 0 ? [] : [...standing, ...this.openWindows.slice(0, characterAt).map((id) => this.windows[id].root)];
    const holes = [
      { hole: body, under: underCharacter },
      { hole: carrier, under: standing.filter((part) => part !== this.carrierPanel) },
    ].filter(({ hole }) => hole.width > 0 && hole.height > 0);
    const page = holes.length === 0 ? undefined : this.root.getBoundingClientRect();
    const clips = [...this.underWindows, ...Object.values(this.windows).map((window) => window.root)].map((part) => {
      const over = holes.filter(({ under }) => under.includes(part));
      if (page === undefined || over.length === 0) return { part, clip: '' };
      const box = part.getBoundingClientRect();
      const cut = over.map(({ hole }) => hole).filter((hole) => overlaps(box, hole));
      return { part, clip: cut.length === 0 ? '' : holeClip(part, box, page, cut) };
    });
    this.character.openBodyHole(body);
    for (const { part, clip } of clips) {
      if ((this.holeClips.get(part) ?? '') === clip) continue;
      this.holeClips.set(part, clip);
      part.style.clipPath = clip;
    }
  }

  /**
   * What moves with time rather than with a frame from the server: the clock's minute, the chat's
   * fading, the line and the banner over the world ending, a gain of experience ending, the seconds
   * left on cooldowns, effects, and cast bars, a fallen Shade's frame fading out, and the time a
   * bounty held has left. The maps follow the player and what they mark (`map`, `undefined` while the player is
   * placed nowhere). The tip shown also follows its part. The line and the banner wait while the
   * fallen notice stands in their place, while a quest shared with the player leaves them no room, and on
   * a finger while that, the menu, a window, or a carrier's panel is open (`roomToSay`). The wear
   * notice waits, its time standing still, while the loading cover stands (`covered`).
   */
  tick(nowMs: number, clock: HUDClock, map?: MapState, covered = false): void {
    const wallMs = this.wallNow();
    this.tracker.tick(wallMs);
    this.quests.tick(wallMs);
    this.chat.tick(nowMs);
    this.questFeedback.tick(nowMs, this.roomToSay);
    this.wearNotice.tick(nowMs, covered || this.saysNothing || (this.coarse && this.questFeedback.showsBanner));
    this.levelBar.tick(nowMs);
    for (const slot of this.abilitySlots) slot?.tick(nowMs);
    this.shadeFrame.tick(nowMs);
    this.placeUnderShade();
    this.ownFrame.effects.tick(nowMs);
    this.targetFrame.effects.tick(nowMs);
    this.targetFrame.cast.tick(nowMs);
    this.ownCast.tick(nowMs);
    if (this.shown) {
      this.smallMap.tick(nowMs, map);
      this.map.tick(nowMs, map);
    }
    // The card says what the purse's tip would, and the tip would cover it.
    if (this.character.amountCard.key === undefined) this.tooltip.refresh(nowMs);
    else this.tooltip.hide();
    const shown = JSON.stringify([clock.worldSeconds === undefined ? null : Math.floor(clock.worldSeconds / 60), clock.place ?? null]);
    if (shown === this.shownClock) return;
    this.shownClock = shown;
    if (clock.worldSeconds === undefined) {
      this.clockTime.textContent = '';
    } else {
      const { hour, minute } = calendarFromWorldSeconds(clock.worldSeconds);
      const day = sunIsUp(hourOfDay(clock.worldSeconds));
      this.clockGlyph.classList.toggle('hud-clock__glyph--day', day);
      this.clockTime.textContent = `${twoDigits(hour)}:${twoDigits(minute)}`;
    }
    setHidden(this.clockGlyph, clock.worldSeconds === undefined);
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

  /** Lets go of what belongs to one dreamer, as another is played: a line typed and not sent, and who was near them. */
  forgetDreamer(): void {
    this.chat.forgetDraft();
    this.nearby.forget();
  }

  /**
   * Escape closes what the HUD has open, one thing at a time: the question before a quest is given up, the
   * menu sheet, an item carried, an item's card or the one that asks how many coins to drop, then the newest window. Reports whether it closed anything. The chat is the shell's to close.
   */
  escape(): boolean {
    if (this.giveUpCard.isOpen) {
      this.giveUpCard.close();
      return true;
    }
    if (this.sheet !== undefined && !isHidden(this.sheet)) {
      this.setSheetOpen(false);
      return true;
    }
    if (this.character.cancelCarry()) return true;
    for (const card of [this.character.card, this.character.amountCard, this.talents.card]) {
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
    // What the Character window, the big map, Talents, and the Quest log have under way goes with them.
    if (!this.openWindows.includes('character')) this.character.closed();
    if (!this.openWindows.includes('map')) this.map.closed();
    if (!this.openWindows.includes('talents')) {
      this.talents.closed();
      this.placer.closed();
    }
    if (!this.openWindows.includes('quests')) this.giveUpCard.close();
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
