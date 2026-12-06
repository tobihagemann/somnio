import { EMOTE_POSES, MOVE_KINDS, clamp } from '@somnio/core';
import type { MoveKind, MoveRefusal } from '@somnio/core';
import { EMOTES } from '@somnio/protocol';
import type { Emote, Pose, Posture } from '@somnio/protocol';
import { wholeSecondsLeft } from '@/client';
import type { FollowRefusal, MoveSpokeState } from '@/client';
import { t } from '@/i18n';
import { element, isHidden, setHidden } from './dom';
import { HUD_ICONS, glyph } from './hudIcons';
import type { HUDGlyph } from './hudIcons';
import { setTip } from './hudTooltip';

/**
 * The emotes as a mouse reaches them, on a wheel at the cursor held open by E, and as a finger does,
 * on the ≡ sheet's Emotes window of the same choices. Every choice keeps its place, and both follow
 * how the player's own body stands: Stand up takes the place of the pose it holds, and Sheathe turns
 * to Draw while the hands are put away. After them come the moves on the dreamer targeted, Swap,
 * Push, and Drag, or Let go while the player drags someone, then Follow, or Stop following while the
 * player follows someone.
 */

/** Held, it opens the wheel. Let go, it does the choice the pointer points at. */
export const EMOTE_WHEEL_KEY = 'e';

/** Sits on the floor, and stands up out of any pose. */
export const SIT_KEY = 'x';

/** Puts away what the hands hold, or draws it again. A German keyboard swaps Y and Z, so the key beside X is bound by both letters. */
export const SHEATHE_KEYS: readonly string[] = ['y', 'z'];

/**
 * What a choice on the wheel or in the window does: an emote, standing up, putting away or drawing
 * what the hands hold, a move on the dreamer targeted, letting go of the one dragged, or following
 * the dreamer targeted or stopping.
 */
export type EmoteChoice = Emote | 'stand' | 'sheathe' | 'draw' | MoveKind | 'letGo' | 'follow' | 'stopFollowing';

/** Each choice's name, a thunk so `t` runs in the locale of the moment, and its glyph. */
const CHOICES: Record<EmoteChoice, { label: () => string; art: HUDGlyph }> = {
  stand: { label: () => t('Stand up'), art: HUD_ICONS.stand },
  wave: { label: () => t('Wave'), art: HUD_ICONS.wave },
  cheer: { label: () => t('Cheer'), art: HUD_ICONS.cheer },
  sit: { label: () => t('Sit'), art: HUD_ICONS.sit },
  lie: { label: () => t('Lie down'), art: HUD_ICONS.lie },
  pushups: { label: () => t('Push-ups'), art: HUD_ICONS.pushups },
  situps: { label: () => t('Sit-ups'), art: HUD_ICONS.situps },
  sheathe: { label: () => t('Sheathe'), art: HUD_ICONS.sheathe },
  draw: { label: () => t('Draw'), art: HUD_ICONS.draw },
  swap: { label: () => t('Swap'), art: HUD_ICONS.swap },
  push: { label: () => t('Push'), art: HUD_ICONS.push },
  drag: { label: () => t('Drag'), art: HUD_ICONS.drag },
  letGo: { label: () => t('Let go'), art: HUD_ICONS.letGo },
  follow: { label: () => t('Follow'), art: HUD_ICONS.follow },
  stopFollowing: { label: () => t('Stop following'), art: HUD_ICONS.stopFollowing },
};

/** The choices that act on another dreamer, which the wheel draws dashed and the Emotes window lists under their own heading. */
const MOVE_CHOICES: ReadonlySet<EmoteChoice> = new Set<EmoteChoice>([...MOVE_KINDS, 'letGo', 'follow', 'stopFollowing']);

/** A place on the wheel and in the Emotes window: its choice, and while a move is refused, the line saying why. */
export interface EmotePlace {
  choice: EmoteChoice;
  refused?: string;
}

/** What the player can do to the dreamer they target, as the wheel and the Emotes window offer it. */
export interface TargetMoves {
  /** The name of the other dreamer targeted, which a refusal on them says; `undefined` with none. */
  targetName: string | undefined;
  /** Whether the player drags someone, whom Let go lets go of in Drag's place. */
  holding: boolean;
  /** Whether the player follows someone, whom Stop following stops following in Follow's place. */
  following: boolean;
  state: (kind: MoveKind) => MoveSpokeState;
  follow: MoveSpokeState<FollowRefusal>;
  /** Now, on the clock the moves' cooldowns end on. */
  nowMs: number;
}

/**
 * The places offered to a body that stands as `posture` says, `undefined` standing with its hands
 * drawn, in their order: the emotes, then Sheathe or Draw, then Swap, Push, and Drag, or Let go in
 * Drag's place while the player drags someone, then Follow, or Stop following in its place while the
 * player follows someone. While posed, Stand up takes the place of the emote whose pose the body
 * holds (`standsIn`). A move refused but by reach carries why.
 */
export function emoteChoices(posture: Posture | undefined, moves: TargetMoves): EmotePlace[] {
  const standing = standsIn(posture?.pose);
  const own: EmoteChoice[] = [...EMOTES.map((emote): EmoteChoice => (emote === standing ? 'stand' : emote)), posture?.sheathed === true ? 'draw' : 'sheathe'];
  const move = (kind: MoveKind): EmotePlace => {
    const { refusal, readyAtMs } = moves.state(kind);
    const refused = refusal === undefined ? undefined : moveRefusalLine(refusal, moves.targetName ?? '', readyAtMs, moves.nowMs);
    return refused === undefined ? { choice: kind } : { choice: kind, refused };
  };
  const follow = (): EmotePlace => {
    const { refusal, readyAtMs } = moves.follow;
    return refusal === undefined
      ? { choice: 'follow' }
      : { choice: 'follow', refused: followRefusalLine(refusal, moves.targetName ?? '', readyAtMs, moves.nowMs) };
  };
  return [
    ...own.map((choice) => ({ choice })),
    move('swap'),
    move('push'),
    moves.holding ? { choice: 'letGo' } : move('drag'),
    moves.following ? { choice: 'stopFollowing' } : follow(),
  ];
}

/** The emote whose place Stand up takes while the body holds `pose`: the one that takes it, and Sit for a seat, which no emote takes. */
function standsIn(pose: Pose | undefined): Emote | undefined {
  if (pose === undefined) return undefined;
  return pose === 'seated' ? 'sit' : EMOTES.find((emote) => EMOTE_POSES[emote] === pose);
}

/**
 * Why a move on `name` is grayed out, by the first need `moveRefusal` says it misses, with the whole
 * seconds left on its cooldown. None out of reach, since the move walks the player up first.
 */
function moveRefusalLine(refusal: MoveRefusal, name: string, readyAtMs: number | undefined, nowMs: number): string | undefined {
  switch (refusal) {
    case 'fallen':
      return t('Not while fallen');
    case 'seated':
      return t('Not while sitting');
    case 'dragging':
      return t('Not while dragging');
    case 'target':
      return t('Target another dreamer first.');
    case 'targetSeated':
      return t('%@ is sitting.', name);
    case 'targetFallen':
      return t('%@ lies fallen. Drag them instead.', name);
    case 'targetStanding':
      return t('Only the fallen can be dragged.');
    case 'targetHeld':
      return t('%@ is being dragged.', name);
    case 'targetDragging':
      return t('%@ is dragging someone.', name);
    case 'cooldown':
      return cooldownLine(readyAtMs, nowMs);
    case 'reach':
      return undefined;
    case 'wall':
      return t('A wall is in the way.');
  }
}

/** Why Follow is grayed out, by `followRefusal`, with the whole seconds left on its cooldown. */
function followRefusalLine(refusal: FollowRefusal, name: string, readyAtMs: number | undefined, nowMs: number): string {
  switch (refusal) {
    case 'fallen':
      return t('Not while fallen');
    case 'target':
      return t('Target another dreamer first.');
    case 'targetFollows':
      return t('%@ is following you.', name);
    case 'cooldown':
      return cooldownLine(readyAtMs, nowMs);
  }
}

/** A cooldown's whole seconds left, as a refused move says them. */
function cooldownLine(readyAtMs: number | undefined, nowMs: number): string {
  return t('Ready in %@ s', String(wholeSecondsLeft(readyAtMs ?? nowMs, nowMs)));
}

/** The key two places share when they offer the same, whatever their refusal lines say, since a line may count down. */
function placeKey(place: EmotePlace): string {
  return place.refused === undefined ? place.choice : `${place.choice}:off`;
}

/** A choice drawn as its glyph over its name. */
function choiceNodes(choice: EmoteChoice): HTMLElement[] {
  const { label, art } = CHOICES[choice];
  return [glyph(art), element('span', { text: label() })];
}

/**
 * The wheel's sizes, in px: how far the spokes stand from the middle, half a spoke, and the hub,
 * inside which the pointer points at nothing. The radius leaves eleven 74 px spokes apart, and
 * `.hud-wheel__ring` in `hud.css` circles 32 px outside it. Half a spoke and the hub mirror
 * `.hud-wheel__spoke` and `.hud-wheel__hub` there.
 */
const WHEEL = { radius: 140, spokeHalf: 37, hub: 46 } as const;

/** How many places the wheel lays out, whatever is offered, so no place moves with the target. */
const WHEEL_PLACES = 11;

/** The direction a place stands in from the middle, in radians clockwise on the page from the right: the first at the top. */
function placeAngle(index: number): number {
  return -Math.PI / 2 + (index * 2 * Math.PI) / WHEEL_PLACES;
}

/** An offset to a hundredth of a pixel, so a place straight up or across is never written as a tiny exponent, which some CSS parsers refuse. */
function pixels(offset: number): number {
  return Math.round(offset * 100) / 100;
}

/** A spoke of the wheel, at its place. */
interface Spoke {
  place: EmotePlace;
  node: HTMLElement;
}

/**
 * The wheel, a ring of round spokes round the cursor with a hub that chooses nothing. It takes no
 * pointer: the place lit is the one whose direction from the middle lies nearest the pointer's,
 * once the pointer has moved since the wheel opened and stands outside the hub. A grayed-out spoke
 * lit says why in the hub and is not chosen.
 */
export class EmoteWheel {
  readonly root: HTMLElement;
  private readonly hub: HTMLElement;
  private readonly spokeLayer: HTMLElement;
  private spokes: Spoke[] = [];
  private shown: string | undefined;
  private center = { x: 0, y: 0 };
  /** Where the pointer was last seen on the page since the wheel opened. */
  private pointer: { x: number; y: number } | undefined;
  private lit: Spoke | undefined;

  constructor() {
    this.spokeLayer = element('div');
    this.hub = element('div', { className: 'hud-wheel__hub' });
    this.root = element('div', {
      className: 'hud-wheel hidden',
      attributes: { role: 'group', 'aria-label': t('Emotes') },
      children: [element('div', { className: 'hud-wheel__ring', attributes: { 'aria-hidden': 'true' } }), this.hub, this.spokeLayer],
    });
  }

  get isOpen(): boolean {
    return !isHidden(this.root);
  }

  /** Opens round a point of the page, kept whole inside the window, with nothing lit until the pointer moves. */
  open(at: { x: number; y: number }, places: readonly EmotePlace[]): void {
    const reach = WHEEL.radius + WHEEL.spokeHalf;
    this.center = { x: clamp(at.x, reach, window.innerWidth - reach), y: clamp(at.y, reach, window.innerHeight - reach) };
    this.root.style.left = `${this.center.x}px`;
    this.root.style.top = `${this.center.y}px`;
    this.pointer = undefined;
    this.render(places);
    setHidden(this.root, false);
  }

  /**
   * The spokes for these places, each at its place clockwise from the top. They are rebuilt only when
   * what a place offers, or whether it is grayed out, changed. A refusal's line, which may count down,
   * is read again each time.
   */
  render(places: readonly EmotePlace[]): void {
    const shown = places.map(placeKey).join();
    if (shown === this.shown) {
      places.forEach((place, index) => {
        const spoke = this.spokes[index];
        if (spoke !== undefined) spoke.place = place;
      });
    } else {
      this.shown = shown;
      this.spokes = places.map((place, index) => spokeAt(place, index));
      this.spokeLayer.replaceChildren(...this.spokes.map((spoke) => spoke.node));
    }
    this.light();
  }

  /** Follows the pointer at a point of the page while the wheel is open. */
  pointAt(x: number, y: number): void {
    if (!this.isOpen) return;
    this.pointer = { x, y };
    this.light();
  }

  /** Closes the wheel, answering the choice lit as it closed, if any and not grayed out. */
  close(): EmoteChoice | undefined {
    const chosen = this.lit?.place.refused === undefined ? this.lit?.place.choice : undefined;
    setHidden(this.root, true);
    this.pointer = undefined;
    this.light();
    return chosen;
  }

  private light(): void {
    this.lit = this.pointedAt();
    for (const spoke of this.spokes) spoke.node.classList.toggle('hud-wheel__spoke--lit', spoke === this.lit);
    const refused = this.lit?.place.refused;
    const hint = refused ?? t('Let go of E to choose');
    if (this.hub.textContent !== hint) this.hub.textContent = hint;
    this.hub.classList.toggle('hud-wheel__hub--refused', refused !== undefined);
  }

  private pointedAt(): Spoke | undefined {
    if (this.pointer === undefined) return undefined;
    const dx = this.pointer.x - this.center.x;
    const dy = this.pointer.y - this.center.y;
    if (Math.hypot(dx, dy) < WHEEL.hub) return undefined;
    const places = Math.round(((Math.atan2(dy, dx) + Math.PI / 2) * WHEEL_PLACES) / (2 * Math.PI));
    return this.spokes[((places % WHEEL_PLACES) + WHEEL_PLACES) % WHEEL_PLACES];
  }
}

/** A spoke drawn at a place, dashed for a move, and grayed out while refused. */
function spokeAt(place: EmotePlace, index: number): Spoke {
  const { choice, refused } = place;
  const node = element('div', {
    className: `hud-wheel__spoke${MOVE_CHOICES.has(choice) ? ' hud-wheel__spoke--move' : ''}${refused === undefined ? '' : ' hud-wheel__spoke--off'}`,
    attributes: { 'data-choice': choice, 'aria-disabled': refused === undefined ? undefined : 'true' },
    children: choiceNodes(choice),
  });
  const angle = placeAngle(index);
  node.style.left = `${pixels(Math.cos(angle) * WHEEL.radius)}px`;
  node.style.top = `${pixels(Math.sin(angle) * WHEEL.radius)}px`;
  return { place, node };
}

/**
 * The finger's Emotes window's choices, each done by a tap while the window stays open: the body's own
 * two to a row, then the moves four to a row under "On your target", a refused one grayed out with a
 * tip saying why.
 */
export class EmoteGrid {
  readonly root: HTMLElement;
  private readonly onChoose: (choice: EmoteChoice) => void;
  private shown: string | undefined;
  /** Why each refused move is refused now, which its tip reads as it counts down. */
  private refused = new Map<EmoteChoice, string>();

  constructor(onChoose: (choice: EmoteChoice) => void) {
    this.onChoose = onChoose;
    this.root = element('div', { className: 'hud-emotes' });
  }

  /** The buttons for these places, kept while what they offer is unchanged, so a tap is never lost to a repaint. */
  render(places: readonly EmotePlace[]): void {
    this.refused = new Map(places.flatMap(({ choice, refused }) => (refused === undefined ? [] : [[choice, refused] as const])));
    const shown = places.map(placeKey).join();
    if (shown === this.shown) return;
    this.shown = shown;
    this.root.replaceChildren(
      ...places.filter(({ choice }) => !MOVE_CHOICES.has(choice)).map((place) => this.button(place)),
      element('h3', { className: 'hud-emotes__heading', text: t('On your target') }),
      ...places.filter(({ choice }) => MOVE_CHOICES.has(choice)).map((place) => this.button(place)),
    );
  }

  private button({ choice, refused }: EmotePlace): HTMLButtonElement {
    const node = element('button', {
      className: `fantasy-button hud-emote${choice === 'stand' ? ' hud-emote--stand' : ''}${MOVE_CHOICES.has(choice) ? ' hud-emote--move' : ''}`,
      attributes: { type: 'button', disabled: refused !== undefined },
      children: choiceNodes(choice),
    });
    node.addEventListener('click', () => this.onChoose(choice));
    if (refused === undefined) return node;
    return setTip(node, () => {
      const warning = this.refused.get(choice);
      return { title: CHOICES[choice].label(), ...(warning === undefined ? {} : { warning }) };
    });
  }
}
