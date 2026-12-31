import type { ConColor, ItemDesign } from '@somnio/core';
import type { Rarity } from '@somnio/protocol';
import { FINGER_HOLD_MS, TAP_SLOP_PX } from '@/client';
import { element, setHidden } from './dom';
import { itemSlot } from './itemIcons';

/**
 * The HUD's one tooltip, in place of the browser's slow `title`. A mouse or a pen resting on a part
 * shows it at once, and leaving the part, pressing, scrolling, or resizing hides it. A finger has
 * no hover, so a part held for `FINGER_HOLD_MS` shows it until the finger lifts, and that press then
 * presses nothing. A tap, or a hold that slides past `TAP_SLOP_PX` first, presses as usual.
 *
 * A button marked to act on the lift (`actsOnLift`) is pressed as its own finger lifts over it, since a
 * browser may make no click of a second finger while the first holds the stick. Which finger's hold
 * showed a tip, and so presses nothing, is known here alone.
 */

/** One fact in a row of them, in Spirit's color when it is an ability's cost, and in the warning's red when it rules the reader out. */
interface TipFact {
  text: string;
  pool?: 'spirit';
  refused?: true;
}

/** A line of a set piece's set, in its tip and in a row of a trader's panel: the set's title or one of its steps, dimmed while it is not in effect. */
export interface TipSetLine {
  text: string;
  on: boolean;
}

/** A line in the color of a target's level against the reader's. */
interface TipConLine {
  text: string;
  con: ConColor;
}

/** What a rank of a talent does, numbered: lit where it is the rank held, and marked where it is the one learned next. */
interface TipRankLine {
  text: string;
  rank: number;
  state: 'held' | 'next' | 'other';
}

/** A line in the warning's red that is no reason the part cannot act now. */
interface TipWarningLine {
  text: string;
  warning: true;
}

/** A caption heading a part of a tip, as the differences an item makes and who drops a set's pieces. */
interface TipCaptionLine {
  text: string;
  caption: true;
}

/** A difference an item would make worn in its slot: a gain in green, a loss in red. */
interface TipDiffLine {
  text: string;
  better: boolean;
}

/** A small dim line that says how to see more, as Shift shows who drops a set. */
interface TipNoteLine {
  text: string;
  note: true;
}

/** Who drops pieces of a set: their name, how many of their pieces the reader holds, and each piece's slot, those held marked. */
interface TipSourceLine {
  source: string;
  have: string;
  slots: readonly { name: string; held: boolean }[];
}

/** Where an arm of a signpost points. */
interface TipWayLine {
  /** The way it points on the screen, in degrees clockwise from pointing right. */
  way: number;
  /** The land it names. */
  text: string;
  /** The levels at home there. */
  level?: string;
  /** The color of the highest of those levels against the reader's. */
  con?: ConColor;
}

export type TipLine = string | TipSetLine | TipConLine | TipRankLine | TipWarningLine | TipCaptionLine | TipDiffLine | TipNoteLine | TipSourceLine | TipWayLine;

export interface Tip {
  title: string;
  /** An item's rarity, whose color the title takes. */
  rarity?: Rarity;
  /** The item whose icon leads the tip, in a slot framed in its rarity's color. */
  icon?: ItemDesign & { rarity: Rarity; count?: number };
  /** Beside the title: the key that works the part, or the seconds an effect has left. */
  aside?: string;
  facts?: readonly TipFact[];
  /**
   * Each a plain line, a set piece's set line, which can be dimmed, a line in a level's color, a
   * talent's rank, a line in red, a caption, a difference, a small dim note, who drops a set's pieces, or where a signpost's arm points.
   */
  lines?: readonly TipLine[];
  /** Why the part cannot act now. */
  warning?: string;
  /** How to act on the part, last and in gold. */
  hint?: string;
  /** Tips that stand beside this one, each under its caption, as what is worn in each slot a bag item compares with. */
  beside?: readonly { caption: string; tip: Tip }[];
}

/**
 * What a part's tip says at a moment on the HUD's clock, read when it shows and on every tick while
 * it does, and whether Shift is held, which may show more.
 */
export type TipSource = (nowMs: number, shift: boolean) => Tip;

const TIPS = new WeakMap<Element, TipSource>();

/**
 * Gives a part of the HUD a tip, by default its accessible name. A part with a tip carries no
 * `title`, whose browser tooltip would show beside it a moment later.
 */
export function setTip<T extends HTMLElement>(node: T, source: TipSource = () => ({ title: node.getAttribute('aria-label') ?? '' })): T {
  TIPS.set(node, source);
  node.removeAttribute('title');
  return node;
}

/** Marks the buttons in a part of the HUD, or the part itself, as pressed by the finger that lifts over them (`HUDTooltip`). */
export function actsOnLift(part: HTMLElement): void {
  part.dataset['actsOnLift'] = '';
}

/** The button that acts on the lift at or above `target`. */
function liftButtonOf(target: Element | null): HTMLElement | undefined {
  const button = target?.closest('button') ?? undefined;
  return button !== undefined && button.closest('[data-acts-on-lift]') !== null ? button : undefined;
}

/** How long after a finger lifted a click of the browser may still be its own, in ms. */
const LATE_CLICK_MS = 1000;

/** A finger or a pen down on the HUD, from its press until it lifts. */
interface Touch {
  /** The button a finger landed on that acts as it lifts. */
  button: HTMLElement | undefined;
  /** Whether its hold showed the part's tip, after which it presses nothing. */
  showedTip: boolean;
}

/** The room between the tip and its part, and between the tip and the window's edges. */
const TIP_GAP_PX = 8;

/** The room a tip about something of the world needs over it. */
const WORLD_TIP_ROOM_PX = 150;

let tipSequence = 0;

export class HUDTooltip {
  readonly root: HTMLElement;
  /** The tips that stand beside the tip, each under its caption (`Tip.beside`): two, as many slots as a piece compares with. */
  readonly besideRoots: readonly HTMLElement[];
  private readonly container: HTMLElement;
  private readonly now: () => number;
  private anchor: HTMLElement | undefined;
  /** Stands where something of the world is drawn, for a tip about it (`showAt`), and lets every press through. */
  private readonly worldAnchor: HTMLElement;
  /** Whether something of the world has a tip to show, behind a HUD part's that came up after it or not. */
  private worldTip = false;
  private shown: string | undefined;
  /** What the tip said with Shift held when its width was last fitted, so one that only moves is not measured again. */
  private fitted: string | undefined;
  /** Whether Shift is held, which a tip may read to show more. */
  private shift = false;
  /** A finger's press on a part, before it has been held long enough to show the part's tip. */
  private hold: { pointerId: number; x: number; y: number; timer: ReturnType<typeof setTimeout> } | undefined;
  /** The finger or pen still down whose hold showed a tip last, whether that tip is still up or not. */
  private heldPointer: number | undefined;
  /** The fingers and pens down on the HUD, by pointer id. */
  private readonly touches = new Map<number, Touch>();
  /** The fingers and pens whose press was settled as they lifted, by a hold's tip or by a lift button, and when, by pointer id. A click the browser still makes for one is swallowed. */
  private readonly settled = new Map<number, number>();
  /** The pointer that lifted last, by its id. */
  private lifted: number | undefined;

  /** `container` is the HUD's root, which holds the tip and every part with one, and `carries` says whether a pointer carries an ability off its slot. */
  constructor(container: HTMLElement, now: () => number, signal: AbortSignal, carries: (pointerId: number) => boolean) {
    this.container = container;
    this.now = now;
    tipSequence += 1;
    this.root = element('div', {
      className: 'fantasy-panel fantasy-panel--thin hud-tip hidden',
      attributes: { role: 'tooltip', id: `somnio-hud-tip-${tipSequence}` },
    });
    this.besideRoots = [0, 1].map(() =>
      element('div', {
        className: 'fantasy-panel fantasy-panel--thin hud-tip hud-tip--beside hidden',
        attributes: { 'aria-hidden': 'true' },
      }),
    );
    this.worldAnchor = element('div', { className: 'hud-tip-anchor', attributes: { 'aria-hidden': 'true' } });
    container.append(this.worldAnchor);
    const holdShift = (held: boolean): void => {
      if (held === this.shift) return;
      this.shift = held;
      this.refresh(this.now());
    };
    window.addEventListener(
      'keydown',
      (event) => {
        if (event.key === 'Shift') holdShift(true);
      },
      { signal },
    );
    window.addEventListener(
      'keyup',
      (event) => {
        if (event.key === 'Shift') holdShift(false);
      },
      { signal },
    );
    window.addEventListener('blur', () => holdShift(false), { signal });
    container.addEventListener('pointerover', (event) => {
      // A finger's tip waits for a hold, and a press held from the play field is a drag or a steer.
      if (event.pointerType === 'touch' || event.buttons !== 0) return;
      this.shift = event.shiftKey;
      const anchor = this.anchorOf(event.target);
      if (anchor !== undefined && anchor !== this.anchor) this.show(anchor, now());
    });
    container.addEventListener('pointerout', (event) => {
      if (this.anchor === undefined || this.heldPointer !== undefined) return;
      const into = event.relatedTarget instanceof Node && this.anchor.contains(event.relatedTarget);
      if (!into && event.target instanceof Node && this.anchor.contains(event.target)) this.hide();
    });
    container.addEventListener('pointerdown', (event) => {
      this.hide();
      this.cancelHold();
      // A pen keeps its id from one press to the next.
      this.settled.delete(event.pointerId);
      const target = event.target instanceof Element ? event.target : null;
      if (event.pointerType === 'mouse') return;
      const anchor = this.anchorOf(target);
      const touch: Touch = { button: event.pointerType === 'touch' ? liftButtonOf(target) : undefined, showedTip: false };
      this.touches.set(event.pointerId, touch);
      if (anchor === undefined) return;
      const timer = setTimeout(() => {
        this.hold = undefined;
        this.heldPointer = event.pointerId;
        touch.showedTip = true;
        this.show(anchor, now());
      }, FINGER_HOLD_MS);
      this.hold = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, timer };
    });
    container.addEventListener('pointermove', (event) => {
      if (this.hold?.pointerId === event.pointerId && Math.hypot(event.clientX - this.hold.x, event.clientY - this.hold.y) > TAP_SLOP_PX) this.cancelHold();
    });
    const release = (event: PointerEvent): void => {
      if (this.hold?.pointerId === event.pointerId) this.cancelHold();
      const touch = this.touches.get(event.pointerId);
      this.touches.delete(event.pointerId);
      if (this.heldPointer === event.pointerId) {
        this.heldPointer = undefined;
        this.hide();
      }
      if (event.type !== 'pointerup') return;
      this.lifted = event.pointerId;
      if (touch === undefined) return;
      const { button, showedTip } = touch;
      if (!showedTip && (button === undefined || carries(event.pointerId))) return;
      // The browser may still make a click of its own for it, on whatever lies there after the press below, or on the button for a finger that lifts a little beside it.
      for (const [pointerId, liftedMs] of this.settled) if (now() - liftedMs > LATE_CLICK_MS) this.settled.delete(pointerId);
      this.settled.set(event.pointerId, now());
      if (showedTip || button === undefined) return;
      if (liftButtonOf(document.elementFromPoint(event.clientX, event.clientY)) === button) button.click();
    };
    container.addEventListener('pointerup', release);
    container.addEventListener('pointercancel', release);
    // Ahead of the pressed part's own listener. A keyboard's click, of no pointer, is never swallowed.
    container.addEventListener(
      'click',
      (event) => {
        if (event.detail === 0) return;
        // Safari before 18.2 says no pointer of a click, which then comes of the one that lifted last.
        const pointerId = event instanceof PointerEvent ? event.pointerId : this.lifted;
        const liftedMs = pointerId === undefined ? undefined : this.settled.get(pointerId);
        if (pointerId === undefined || liftedMs === undefined) return;
        this.settled.delete(pointerId);
        if (now() - liftedMs > LATE_CLICK_MS) return;
        event.preventDefault();
        event.stopPropagation();
      },
      true,
    );
    // Only a scroll that moves the part: the chat scrolls to each new line under a tip on the belt.
    window.addEventListener(
      'scroll',
      (event) => {
        if (this.anchor !== undefined && event.target instanceof Node && event.target.contains(this.anchor)) this.hide();
      },
      { capture: true, signal },
    );
    window.addEventListener('resize', () => this.hide(), { signal });
    signal.addEventListener('abort', () => this.cancelHold());
  }

  /**
   * Follows what the shown tip's part says now, touching the tip only when that changed, and hides
   * it once the part is gone or hidden. It is placed by the height of what it says with Shift held,
   * and as wide as that needs, so Shift only moves its bottom edge, and each tip beside it stands on the side away from its part,
   * the second beyond the first, top level with it.
   */
  refresh(nowMs: number): void {
    const anchor = this.anchor;
    if (anchor === undefined) return;
    if (!anchor.isConnected || anchor.closest('.hidden') !== null) {
      this.hide();
      return;
    }
    const source = TIPS.get(anchor)!;
    const tip = source(nowMs, this.shift);
    // A tip about the world moves with what it is about. Its anchor's own style says where that is, so no
    // layout is read.
    const shown = JSON.stringify(tip) + (anchor === this.worldAnchor ? anchor.style.cssText : '');
    if (shown === this.shown) return;
    this.shown = shown;
    setHidden(this.root, false);
    const tall = this.shift ? tip : source(nowMs, true);
    this.root.replaceChildren(...tipNodes(tall));
    const said = JSON.stringify(tall);
    if (said !== this.fitted) fitWidth(this.root);
    this.fitted = said;
    const tallHeight = this.root.offsetHeight;
    this.root.replaceChildren(...tipNodes(tip));
    placeTip(this.root, anchor, this.container, tallHeight);
    this.besideRoots.forEach((root, index) => {
      const beside = tip.beside?.[index];
      setHidden(root, beside === undefined);
      if (beside === undefined) return;
      root.replaceChildren(element('p', { className: 'hud-tip__worn', text: beside.caption }), ...tipNodes(beside.tip));
      fitWidth(root);
      if (index === 0) placeAside(root, this.root, anchor, this.container);
      else placeBeyond(root, this.besideRoots[index - 1]!, this.root, this.container);
    });
  }

  /**
   * Shows what something of the world says over where it is drawn, in CSS px from the container's top
   * left, or puts that tip away. It takes the place of a HUD part's tip as it comes up, and gives way
   * to one that comes up after it. `beside` has it stand beside the box, which it does anyway where
   * there is no room over it.
   */
  showAt(tip: Tip | undefined, box?: { left: number; top: number; width: number; height: number }, beside = false): void {
    if (tip === undefined || box === undefined) {
      this.worldTip = false;
      if (this.anchor === this.worldAnchor) this.hide();
      return;
    }
    if (this.worldTip && this.anchor !== undefined && this.anchor !== this.worldAnchor) return;
    this.worldTip = true;
    for (const [side, px] of Object.entries(box)) this.worldAnchor.style.setProperty(side, `${Math.round(px)}px`);
    // Under it, the tip would cover whoever stands before it, so with no room over it, it stands beside it.
    this.worldAnchor.toggleAttribute('data-tip-beside', beside || box.top < WORLD_TIP_ROOM_PX);
    setTip(this.worldAnchor, () => tip);
    if (this.anchor === this.worldAnchor) this.refresh(this.now());
    else this.show(this.worldAnchor, this.now());
  }

  hide(): void {
    this.anchor?.removeAttribute('aria-describedby');
    this.anchor = undefined;
    this.shown = undefined;
    setHidden(this.root, true);
    for (const root of this.besideRoots) setHidden(root, true);
  }

  private show(anchor: HTMLElement, nowMs: number): void {
    this.hide();
    this.anchor = anchor;
    anchor.setAttribute('aria-describedby', this.root.id);
    this.refresh(nowMs);
  }

  private cancelHold(): void {
    if (this.hold !== undefined) clearTimeout(this.hold.timer);
    this.hold = undefined;
  }

  /** The nearest part with a tip at or above `target`, within the HUD. */
  private anchorOf(target: EventTarget | null): HTMLElement | undefined {
    for (let node = target instanceof Element ? target : null; node !== null && node !== this.container; node = node.parentElement) {
      if (node instanceof HTMLElement && TIPS.has(node)) return node;
    }
    return undefined;
  }
}

/**
 * Narrows a shown tip to its text. A box whose text wraps stays as wide as it may be, however short its
 * lines come out, so this finds the least width at which it grows no taller and nothing sticks out.
 */
function fitWidth(node: HTMLElement): void {
  // Past the narrowest the box may be, a word or a line that never wraps would run over its padding.
  node.style.width = 'min-content';
  let tight = node.offsetWidth;
  node.style.width = '';
  // `offsetWidth` rounds, and a line that lost a fraction of a pixel would wrap.
  let fits = node.offsetWidth + 1;
  const height = node.offsetHeight;
  while (fits - tight > 1) {
    const width = Math.floor((fits + tight) / 2);
    node.style.width = `${width}px`;
    if (node.offsetHeight > height) tight = width;
    else fits = width;
  }
  node.style.width = `${fits}px`;
}

/**
 * Places `node`, shown in `container`, centered over `anchor`, or under it where there is no room
 * above, and inside the container: where it fits neither way, it rises over the anchor rather than
 * past the container's foot. It is placed as though `tallest` high where that is more than its own
 * height, so a taller version of it fits in the same place.
 */
export function placeBeside(node: HTMLElement, anchor: HTMLElement, container: HTMLElement, tallest = 0): void {
  const bounds = container.getBoundingClientRect();
  const part = anchor.getBoundingClientRect();
  const width = node.offsetWidth;
  const height = Math.max(node.offsetHeight, tallest);
  const centered = part.left + part.width / 2 - width / 2 - bounds.left;
  const left = Math.max(TIP_GAP_PX, Math.min(centered, bounds.width - width - TIP_GAP_PX));
  const above = part.top - bounds.top - TIP_GAP_PX - height;
  const below = part.bottom - bounds.top + TIP_GAP_PX;
  const top = above >= TIP_GAP_PX ? above : Math.max(TIP_GAP_PX, Math.min(below, bounds.height - height - TIP_GAP_PX));
  node.style.left = `${Math.round(left)}px`;
  node.style.top = `${Math.round(top)}px`;
}

/**
 * Places a tip or a card shown in `container` for `anchor`: beside the part of the HUD that holds the
 * anchor and says so (`data-tip-beside`), so a talent's tip never covers a tree, and else over the
 * anchor (`placeBeside`). Beside stands left of that part, or right of it where there is no room on
 * the left, its top level with the anchor's. Where there is room on neither side, it stands beside
 * the anchor itself, inside the container. Either way it is placed as though `tallest` high where
 * that is more than its own height.
 */
export function placeTip(node: HTMLElement, anchor: HTMLElement, container: HTMLElement, tallest = 0): void {
  const part = anchor.closest<HTMLElement>('[data-tip-beside]');
  if (part === null) {
    placeBeside(node, anchor, container, tallest);
    return;
  }
  const bounds = container.getBoundingClientRect();
  const box = part.getBoundingClientRect();
  const at = anchor.getBoundingClientRect();
  const width = node.offsetWidth;
  const height = Math.max(node.offsetHeight, tallest);
  let left = box.left - bounds.left - TIP_GAP_PX - width;
  if (left < TIP_GAP_PX) left = box.right - bounds.left + TIP_GAP_PX;
  if (left + width > bounds.width - TIP_GAP_PX) {
    const right = at.right - bounds.left + TIP_GAP_PX;
    left = right + width <= bounds.width - TIP_GAP_PX ? right : at.left - bounds.left - TIP_GAP_PX - width;
  }
  left = Math.max(TIP_GAP_PX, Math.min(left, bounds.width - width - TIP_GAP_PX));
  const top = Math.max(TIP_GAP_PX, Math.min(at.top - bounds.top, bounds.height - height - TIP_GAP_PX));
  node.style.left = `${Math.round(left)}px`;
  node.style.top = `${Math.round(top)}px`;
}

/**
 * Places `node` beside `tip`, the tip of `anchor`, all shown in `container`: on the side of the tip
 * away from the anchor, so away from a window the tip stands beside, or away from the container's
 * middle for a tip centered over its anchor, and on the other side where it does not fit, its top
 * level with the tip's.
 */
function placeAside(node: HTMLElement, tip: HTMLElement, anchor: HTMLElement, container: HTMLElement): void {
  const bounds = container.getBoundingClientRect();
  const box = tip.getBoundingClientRect();
  const part = anchor.getBoundingClientRect();
  const width = node.offsetWidth;
  const leftOf = box.left - bounds.left - TIP_GAP_PX - width;
  const rightOf = box.right - bounds.left + TIP_GAP_PX;
  const center = box.left + box.width / 2;
  const off = center - (part.left + part.width / 2);
  const towardLeft = Math.abs(off) > part.width / 2 ? off < 0 : center - bounds.left > bounds.width / 2;
  const fitsLeft = leftOf >= TIP_GAP_PX;
  const fitsRight = rightOf + width <= bounds.width - TIP_GAP_PX;
  const left = towardLeft ? (fitsLeft || !fitsRight ? leftOf : rightOf) : fitsRight || !fitsLeft ? rightOf : leftOf;
  const top = Math.min(box.top - bounds.top, bounds.height - node.offsetHeight - TIP_GAP_PX);
  node.style.left = `${Math.round(Math.max(TIP_GAP_PX, Math.min(left, bounds.width - width - TIP_GAP_PX)))}px`;
  node.style.top = `${Math.round(Math.max(TIP_GAP_PX, top))}px`;
}

/**
 * Places `node` beyond `prior`, a tip standing beside `tip`, all shown in `container`: on the side of
 * `prior` away from `tip`, its top level with it, and where it does not fit there, under `prior`, so
 * it never covers `tip`.
 */
function placeBeyond(node: HTMLElement, prior: HTMLElement, tip: HTMLElement, container: HTMLElement): void {
  const bounds = container.getBoundingClientRect();
  const box = prior.getBoundingClientRect();
  const width = node.offsetWidth;
  const beyond = box.left < tip.getBoundingClientRect().left ? box.left - bounds.left - TIP_GAP_PX - width : box.right - bounds.left + TIP_GAP_PX;
  const fits = beyond >= TIP_GAP_PX && beyond + width <= bounds.width - TIP_GAP_PX;
  const left = fits ? beyond : box.left - bounds.left;
  const top = fits ? box.top - bounds.top : box.bottom - bounds.top + TIP_GAP_PX;
  node.style.left = `${Math.round(Math.max(TIP_GAP_PX, Math.min(left, bounds.width - width - TIP_GAP_PX)))}px`;
  node.style.top = `${Math.round(Math.max(TIP_GAP_PX, Math.min(top, bounds.height - node.offsetHeight - TIP_GAP_PX)))}px`;
}

/** What a tip says, as the elements that show it. */
export function tipNodes(tip: Tip): HTMLElement[] {
  const aside = tip.aside === undefined ? [] : [element('span', { className: 'hud-tip__aside', text: tip.aside })];
  const facts = (tip.facts ?? []).map(({ text, pool, refused }) => {
    const modifier = pool ?? (refused === true ? 'refused' : undefined);
    return element('span', { className: modifier === undefined ? 'hud-tip__fact' : `hud-tip__fact hud-tip__fact--${modifier}`, text });
  });
  const titles = [
    element('div', {
      className: 'hud-tip__head',
      children: [
        element('span', { className: tip.rarity === undefined ? 'hud-tip__title' : `hud-tip__title hud-rarity--${tip.rarity}`, text: tip.title }),
        ...aside,
      ],
    }),
    ...(facts.length === 0 ? [] : [element('div', { className: 'hud-tip__facts', children: facts })]),
  ];
  const top =
    tip.icon === undefined
      ? titles
      : [
          element('div', {
            className: 'hud-tip__top',
            children: [itemSlot(tip.icon), element('div', { className: 'hud-tip__titles', children: titles })],
          }),
        ];
  return [
    ...top,
    ...(tip.lines ?? []).map((line) => {
      if (typeof line === 'string') return element('p', { className: 'hud-tip__line', text: line });
      if ('way' in line) {
        const arrow = element('span', { className: 'hud-tip__arrow', attributes: { 'aria-hidden': 'true' } });
        const level =
          line.level === undefined
            ? []
            : [element('span', { className: 'hud-tip__way-level', attributes: { 'data-con': line.con ?? 'yellow' }, text: line.level })];
        arrow.style.rotate = `${Math.round(line.way)}deg`;
        return element('p', { className: 'hud-tip__way', children: [arrow, element('span', { text: line.text }), ...level] });
      }
      if ('con' in line) return element('p', { className: 'hud-tip__line', attributes: { 'data-con': line.con }, text: line.text });
      if ('rank' in line) {
        return element('p', {
          className: `hud-tip__rank hud-tip__rank--${line.state}`,
          children: [element('span', { className: 'hud-tip__rank-number', text: String(line.rank) }), element('span', { text: line.text })],
        });
      }
      if ('warning' in line) return element('p', { className: 'hud-tip__warning', text: line.text });
      if ('caption' in line) return element('p', { className: 'hud-tip__line hud-tip__line--caption', text: line.text });
      if ('better' in line) return element('p', { className: `hud-tip__line hud-tip__diff hud-tip__diff--${line.better ? 'up' : 'down'}`, text: line.text });
      if ('note' in line) return element('p', { className: 'hud-tip__line hud-tip__note', text: line.text });
      if ('source' in line) {
        const slots = line.slots.flatMap(({ name, held }, index) => [
          ...(index === 0 ? [] : [document.createTextNode(', ')]),
          element('span', { className: held ? 'hud-tip__slot hud-tip__slot--held' : 'hud-tip__slot', text: name }),
        ]);
        return element('div', {
          className: 'hud-tip__source',
          children: [
            element('span', { className: 'hud-tip__source-name', text: line.source }),
            element('span', { className: 'hud-tip__source-have', text: line.have }),
            element('p', { className: 'hud-tip__source-slots', children: slots }),
          ],
        });
      }
      return element('p', { className: line.on ? 'hud-tip__line' : 'hud-tip__line hud-tip__line--off', text: line.text });
    }),
    ...(tip.warning === undefined ? [] : [element('p', { className: 'hud-tip__warning', text: tip.warning })]),
    ...(tip.hint === undefined ? [] : [element('p', { className: 'hud-tip__hint', text: tip.hint })]),
  ];
}
