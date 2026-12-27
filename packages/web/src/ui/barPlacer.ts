import type { AbilityId, Bar } from '@somnio/core';
import { t } from '@/i18n';
import { ABILITY_PICTURES } from './abilityPictures';
import { hideFist, showFist } from './cursors';
import { element, picture, setHidden } from './dom';
import { placeBeside } from './hudTooltip';
import { LIFT_SLOP_PX, REFUSAL_MS } from './characterWindow';

/**
 * Putting abilities on the bar's places, slots 2 to 6. An ability is dragged from the book onto a
 * slot, from one slot onto another, which swaps the two, or off a slot onto anything but a slot,
 * which clears it. A click or a tap on a book's row picks the ability up instead, and a press on a
 * slot, or the key of its slot, puts it there. While Talents is closed a slot gives up its ability
 * only with Shift held. Nothing on the bar moves in a fight.
 */

/** How near a finger's drop comes to a slot's center to take it, in px, since the finger covers the slot. */
const FINGER_DROP_PX = 44;

/** How far past a slot's edge a mouse's drop still takes it, in px. */
const MOUSE_DROP_SLACK_PX = 3;

/** What the placer asks of the HUD. */
export interface BarPlacerHost {
  /** The five places of the bar on the belt, in the order of slots 2 to 6. */
  slots: () => readonly HTMLElement[];
  /** Whether the Talents window is open, without which a slot gives up its ability only with Shift held. */
  isTalentsOpen: () => boolean;
  /** Asks for the bar's five places. */
  onSetBar: (places: Bar) => void;
  /** Hears an ability picked up or put down, which the book marks. */
  onPickedChange: () => void;
  /** Hears an ability lifted, so the HUD's tip gives way to it. */
  onLift: () => void;
  /** Hears a refusal said beside a slot or a row. */
  onRefused: () => void;
}

/**
 * An ability pressed, from pointerdown until it is let go. It is carried (`lifted`) once the press
 * moves past `LIFT_SLOP_PX`, which from a slot also takes Shift held or the Talents window open.
 */
interface Carry {
  pointerId: number;
  pointerType: string;
  abilityId: AbilityId;
  /** The slot it is taken from, from 0, or `undefined` from the book. */
  from: number | undefined;
  source: HTMLElement;
  startX: number;
  startY: number;
  grabX: number;
  grabY: number;
  lifted: boolean;
  over: number | undefined;
}

export class BarPlacer {
  /** What follows the pointer while an ability is carried. */
  readonly ghost: HTMLElement;
  /** A refusal's line beside the slot or the row it was said at. */
  readonly notice: HTMLElement;
  /** The ability picked up in the book, which the next press on a slot puts there. */
  picked: AbilityId | undefined;
  private readonly host: BarPlacerHost;
  private readonly coarse: boolean;
  private bar: Bar = [];
  private inFight = false;
  private carry: Carry | undefined;
  /** A press that carried or put down an ability is no click on the slot it ended on. */
  private swallowClick = false;
  private refusal: ReturnType<typeof setTimeout> | undefined;

  constructor(host: BarPlacerHost, coarse: boolean, signal: AbortSignal) {
    this.host = host;
    this.coarse = coarse;
    this.ghost = element('div', { className: 'hud-ghost hud-ghost--ability hidden', attributes: { 'aria-hidden': 'true' } });
    this.notice = element('div', { className: 'fantasy-panel fantasy-panel--thin hud-tip hud-notice hidden', attributes: { role: 'status' } });
    // Ahead of the slot's own click, which a disabled slot never gets, so a slot cooling down still takes an ability.
    window.addEventListener('pointerdown', (event) => this.pressSlot(event), { capture: true, signal });
    window.addEventListener('pointermove', (event) => this.move(event), { signal });
    window.addEventListener('pointerup', (event) => this.release(event, false), { signal });
    window.addEventListener('pointercancel', (event) => this.release(event, true), { signal });
    // A window that loses the focus may never see the press let go.
    window.addEventListener('blur', () => this.cancelCarry(), { signal });
    signal.addEventListener('abort', () => this.clearRefusal());
  }

  /** The bar in use and whether a nightmare fights the player, as the slots show them. */
  render(bar: Bar, inFight: boolean): void {
    this.bar = bar;
    this.inFight = inFight;
    this.markSlots();
  }

  /** A press on a book's row: picks its ability up, or puts it down again, refused in a fight. */
  pick(abilityId: AbilityId, row: HTMLElement): void {
    if (this.swallow()) return;
    if (this.inFight) {
      this.refuse(row, t('Not while a nightmare fights you.'));
      return;
    }
    this.picked = this.picked === abilityId ? undefined : abilityId;
    this.markSlots();
    this.host.onPickedChange();
  }

  /** Puts the ability picked up on the place of slot `index + 2`, refused in a fight. Reports whether one was picked up. */
  placePicked(index: number): boolean {
    const abilityId = this.picked;
    if (abilityId === undefined) return false;
    if (this.inFight) {
      const slot = this.host.slots()[index];
      if (slot !== undefined) this.refuse(slot, t('Not while a nightmare fights you.'));
      return true;
    }
    this.dropPicked();
    this.assign(abilityId, index);
    return true;
  }

  /** Puts down the ability picked up. Reports whether one was. */
  dropPicked(): boolean {
    if (this.picked === undefined) return false;
    this.picked = undefined;
    this.markSlots();
    this.host.onPickedChange();
    return true;
  }

  /** Lets go of an ability carried, leaving the bar as it was. Reports whether one was. */
  cancelCarry(): boolean {
    const carry = this.carry;
    if (carry === undefined) return false;
    this.endCarry(carry);
    return carry.lifted;
  }

  /** Whether the pointer carries an ability, whose lift then presses nothing. */
  carries(pointerId: number): boolean {
    return this.carry?.pointerId === pointerId && this.carry.lifted;
  }

  /** As Talents closes: an ability pressed in the book or picked up there goes with it. */
  closed(): void {
    if (this.carry?.from === undefined) this.cancelCarry();
    this.dropPicked();
  }

  /** Whether the click a slot or a row just got ended a carry or put an ability down, and so does nothing else. */
  swallow(): boolean {
    const swallowed = this.swallowClick;
    this.swallowClick = false;
    return swallowed;
  }

  /** A press on a book's row's picture, or on the row on a mouse, which carries its ability once it moves. */
  pressBook(event: PointerEvent, abilityId: AbilityId, source: HTMLElement): void {
    if (event.button !== 0 || this.carry !== undefined) return;
    this.startCarry(event, abilityId, undefined, source);
  }

  /** A press on a slot: puts the ability picked up there, or else may carry the slot's ability away. */
  private pressSlot(event: PointerEvent): void {
    this.swallowClick = false;
    if (event.button !== 0 || this.carry !== undefined) return;
    const slots = this.host.slots();
    const node = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-bar-place]') : null;
    const index = node === null ? -1 : slots.indexOf(node);
    if (index < 0) return;
    if (this.picked !== undefined) {
      this.placePicked(index);
      this.swallowClick = true;
      event.preventDefault();
      return;
    }
    const abilityId = this.bar[index];
    if (abilityId !== undefined) this.startCarry(event, abilityId, index, node!);
  }

  private startCarry(event: PointerEvent, abilityId: AbilityId, from: number | undefined, source: HTMLElement): void {
    const rect = source.getBoundingClientRect();
    this.carry = {
      pointerId: event.pointerId,
      pointerType: event.pointerType,
      abilityId,
      from,
      source,
      startX: event.clientX,
      startY: event.clientY,
      grabX: Math.min(Math.max(event.clientX - rect.left, 0), rect.width),
      grabY: Math.min(Math.max(event.clientY - rect.top, 0), rect.height),
      lifted: false,
      over: undefined,
    };
    if (this.gives(from, event.shiftKey)) showFist(event.pointerType);
  }

  /** Whether a press there takes the ability along as it moves: from the book always, from a slot with Shift held or Talents open. */
  private gives(from: number | undefined, shiftKey: boolean): boolean {
    return from === undefined || shiftKey || this.host.isTalentsOpen();
  }

  private move(event: PointerEvent): void {
    const carry = this.carry;
    if (carry?.pointerId !== event.pointerId) return;
    if (!carry.lifted) {
      const slop = carry.pointerType === 'mouse' ? LIFT_SLOP_PX.mouse : LIFT_SLOP_PX.other;
      if (Math.hypot(event.clientX - carry.startX, event.clientY - carry.startY) <= slop) return;
      if (!this.gives(carry.from, event.shiftKey)) return;
      this.lift(carry);
    }
    this.ghost.style.transform = `translate3d(${event.clientX - carry.grabX}px, ${event.clientY - carry.grabY}px, 0)`;
    const over = this.slotAt(event.clientX, event.clientY);
    if (over !== carry.over) {
      if (carry.over !== undefined) this.host.slots()[carry.over]?.classList.remove('hud-bar-place--over');
      if (over !== undefined && !this.inFight) this.host.slots()[over]?.classList.add('hud-bar-place--over');
      carry.over = over;
    }
    this.ghost.classList.toggle('hud-ghost--refuse', this.inFight && over !== undefined);
    this.ghost.classList.toggle('hud-ghost--world', over === undefined && carry.from !== undefined && !this.inFight);
  }

  private release(event: PointerEvent, canceled: boolean): void {
    const carry = this.carry;
    if (carry?.pointerId !== event.pointerId) return;
    this.endCarry(carry);
    if (!carry.lifted) return;
    this.swallowClick = true;
    if (canceled) return;
    const over = this.slotAt(event.clientX, event.clientY);
    if (this.inFight) {
      if (over !== undefined) this.refuse(this.host.slots()[over]!, t('Not while a nightmare fights you.'));
      return;
    }
    if (over !== undefined) this.assign(carry.abilityId, over);
    else if (carry.from !== undefined) this.host.onSetBar(this.bar.map((abilityId, index) => (index === carry.from ? undefined : abilityId)));
  }

  /** The ability leaves its place for the ghost, and every slot shows it would take it, but in a fight. */
  private lift(carry: Carry): void {
    carry.lifted = true;
    this.clearRefusal();
    this.host.onLift();
    showFist(carry.pointerType);
    this.ghost.className = 'hud-ghost hud-ghost--ability';
    this.ghost.replaceChildren(
      picture(ABILITY_PICTURES[carry.abilityId]),
      element('span', { className: 'hud-ghost__caption hud-ghost__caption--drop', text: t('Clear slot') }),
      element('span', { className: 'hud-ghost__caption hud-ghost__caption--refuse', text: t('Not in a fight') }),
    );
    carry.source.classList.add('hud-bar-place--lifted');
    this.markSlots();
  }

  private endCarry(carry: Carry): void {
    this.carry = undefined;
    hideFist();
    if (!carry.lifted) return;
    setHidden(this.ghost, true);
    carry.source.classList.remove('hud-bar-place--lifted');
    if (carry.over !== undefined) this.host.slots()[carry.over]?.classList.remove('hud-bar-place--over');
    this.markSlots();
  }

  /** Rings every slot in gold while an ability is carried or picked up, outside a fight, and opens the hand over one that gives up its ability to a drag. */
  private markSlots(): void {
    const fits = !this.inFight && (this.picked !== undefined || this.carry?.lifted === true);
    const gives = this.picked === undefined && this.host.isTalentsOpen();
    this.host.slots().forEach((slot, index) => {
      slot.classList.toggle('hud-bar-place--fits', fits);
      slot.classList.toggle('cursor-open', gives && this.bar[index] !== undefined);
    });
  }

  /** The slot a drop at the point takes: under a mouse the one it lies on, and under a finger the nearest within `FINGER_DROP_PX`. */
  private slotAt(x: number, y: number): number | undefined {
    let best: { index: number; distance: number } | undefined;
    this.host.slots().forEach((slot, index) => {
      const rect = slot.getBoundingClientRect();
      const distance = Math.hypot(x - (rect.left + rect.width / 2), y - (rect.top + rect.height / 2));
      const slack = MOUSE_DROP_SLACK_PX;
      const inside = this.coarse
        ? distance < FINGER_DROP_PX
        : x >= rect.left - slack && x <= rect.right + slack && y >= rect.top - slack && y <= rect.bottom + slack;
      if (inside && (best === undefined || distance < best.distance)) best = { index, distance };
    });
    return best?.index;
  }

  /** Puts the ability on the place, the ability there taking the place it leaves, if it held one. */
  private assign(abilityId: AbilityId, index: number): void {
    const places = [...this.bar];
    const was = places.indexOf(abilityId);
    const displaced = places[index];
    places[index] = abilityId;
    if (was >= 0 && was !== index) places[was] = displaced;
    this.host.onSetBar(places);
  }

  /** Says why the ability did not move, beside the slot or the row. */
  private refuse(anchor: HTMLElement, text: string): void {
    this.clearRefusal();
    this.notice.replaceChildren(element('p', { className: 'hud-tip__warning', text }));
    setHidden(this.notice, false);
    placeBeside(this.notice, anchor, this.notice.parentElement ?? anchor);
    this.refusal = setTimeout(() => this.clearRefusal(), REFUSAL_MS);
    this.host.onRefused();
  }

  private clearRefusal(): void {
    if (this.refusal === undefined) return;
    clearTimeout(this.refusal);
    this.refusal = undefined;
    setHidden(this.notice, true);
  }
}
