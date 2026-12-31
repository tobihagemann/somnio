import type { ItemInstance } from '@somnio/core';
import { t } from '@/i18n';
import { element, setHidden, smallButton } from './dom';
import { placeTip, setTip, tipNodes } from './hudTooltip';
import { itemTip, itemTitle } from './itemText';
import type { ItemReader } from './itemText';

/**
 * The windows the HUD's menu opens: Players, Character, and the Quest log. Each is a titled panel
 * with a ✕, built once and shown or hidden, its contents kept while what they show is unchanged.
 */

export class HUDWindow {
  readonly root: HTMLElement;
  readonly close: HTMLButtonElement;
  private readonly heading: HTMLElement;

  constructor(title: string, onClose: () => void, body: readonly Node[]) {
    const [heading, close] = windowHead(title, onClose);
    this.heading = heading;
    this.close = close;
    this.root = element('section', {
      className: 'fantasy-panel fantasy-panel--opaque hud-window hidden',
      attributes: { 'aria-label': title },
      children: [heading, close, element('div', { className: 'hud-window__body', children: body })],
    });
  }

  /** Puts `heading` on the window's banner. The window and its ✕ keep the name it was made with. */
  showHeading(heading: string): void {
    if (this.heading.textContent !== heading) this.heading.textContent = heading;
  }
}

/** A panel's title on its banner, and the ✕ on the panel's corner. */
export function windowHead(title: string, onClose: () => void): [heading: HTMLElement, close: HTMLButtonElement] {
  return [element('h2', { className: 'overlay-title', text: title }), closeButton(title, onClose)];
}

/** The ✕ on a panel's top-right corner, which the panel positions, named for what it closes. */
export function closeButton(title: string, onClose: () => void): HTMLButtonElement {
  const close = element('button', { className: 'fantasy-close', attributes: { type: 'button', 'aria-label': t('Close %@', title) } });
  close.addEventListener('click', onClose);
  return setTip(close);
}

/** What the Players list marks: the player's own name, and the target's. */
export interface PlayersSelection {
  own: string;
  target: string | undefined;
}

/** Every dreamer whose body this client holds, the player among them, by name. A press on a name makes that dreamer the target, the player's own making them their own. */
export class PlayersList {
  readonly nodes: readonly HTMLElement[];
  private readonly list: HTMLElement;
  private readonly footer: HTMLElement;
  private readonly onPressPlayer: (name: string) => void;
  private readonly onPressOwn: () => void;
  private shown: string | undefined;

  constructor(onPressPlayer: (name: string) => void, onPressOwn: () => void) {
    this.onPressPlayer = onPressPlayer;
    this.onPressOwn = onPressOwn;
    this.list = element('div', { className: 'hud-list hud-list--players fantasy-scroll', attributes: { role: 'list' } });
    this.footer = element('div', { className: 'hud-list__footer' });
    this.nodes = [this.list, this.footer];
  }

  render(players: readonly string[], selection: PlayersSelection): void {
    // A name replaced between press and release is never pressed, and the shell renders on every
    // `energy` frame. The roster is sorted in place as names join, so its content is compared.
    const shown = JSON.stringify([players, selection]);
    if (shown === this.shown) return;
    this.shown = shown;
    this.list.replaceChildren(
      ...players.map((name) => {
        const own = name === selection.own;
        const press = element('button', {
          className: 'hud-list__select',
          text: name,
          attributes: { type: 'button', 'aria-pressed': String(name === selection.target) },
        });
        press.addEventListener('click', () => (own ? this.onPressOwn() : this.onPressPlayer(name)));
        return element('div', { className: 'hud-list__row', attributes: { role: 'listitem' }, children: [press] });
      }),
    );
    this.footer.textContent = t('Dreamers here: %@', String(players.length));
  }
}

/**
 * An item card's main action, and `warning` saying why not while an action cannot run. A droppable item
 * in the bag also gets a drop, and `atCarrier` what the carrier whose panel is open takes it for: a sale
 * at the shop, or a place in the chest.
 */
export interface ItemAction {
  label: string;
  run: (() => void) | undefined;
  warning?: string | undefined;
  drop?: () => void;
  atCarrier?: { label: string; ariaLabel?: string; run: (() => void) | undefined } | undefined;
}

/**
 * A card a part opens beside it, by a tap or Enter on it: what the part's tip says and the buttons
 * for what a press can do there. Unlike the HUD's tip it takes the pointer, so it is a dialog that
 * holds buttons rather than a tooltip. It closes on a press anywhere else, on Escape, and once one of
 * its buttons is pressed.
 */
export class HUDCard {
  readonly root: HTMLElement;
  /** What the card says, which scrolls in a short window while its buttons stay in view. */
  protected readonly lines: HTMLElement;
  private readonly onClose: () => void;
  private shown: { key: string; anchor: HTMLElement } | undefined;

  /** `onClose` hears of every close, since a part hidden under the pointer reports no leave. */
  constructor(onClose: () => void, signal: AbortSignal, className = 'hud-item-card') {
    this.onClose = onClose;
    this.root = element('section', {
      className: `fantasy-panel fantasy-panel--thin hud-tip ${className} hidden`,
      attributes: { role: 'dialog', tabindex: -1 },
    });
    this.lines = element('div', { className: 'fantasy-scroll hud-item-card__lines' });
    // Ahead of whatever the press lands on. A press on the part itself closes the card through its click.
    document.addEventListener(
      'pointerdown',
      (event) => {
        if (this.shown === undefined || !(event.target instanceof Node)) return;
        if (!this.root.contains(event.target) && !this.shown.anchor.contains(event.target)) this.close();
      },
      { capture: true, signal },
    );
    // Placed beside its part, it would be left behind by a scroll that moves the part, or a resize.
    window.addEventListener(
      'scroll',
      (event) => {
        if (this.shown !== undefined && event.target instanceof Node && event.target.contains(this.shown.anchor)) this.close();
      },
      { capture: true, signal },
    );
    window.addEventListener('resize', () => this.close(), { signal });
  }

  /** What the open card is for, by the key it was opened with. */
  get key(): string | undefined {
    return this.shown?.key;
  }

  /** A button of the card, which closes it and then runs `run`, grayed out while `run` is `undefined`. */
  button(label: string, run: (() => void) | undefined): HTMLButtonElement {
    const press = smallButton(label, () => {
      this.close();
      run?.();
    });
    press.disabled = run === undefined;
    return press;
  }

  /**
   * Opens the card beside `anchor`, the part it was pressed on, saying `lines` over `buttons`, and
   * gives `focus` the keyboard when it is given and pressable, else the card. Opened again for the
   * same `key`, its lines keep where they were scrolled to.
   */
  present(
    anchor: HTMLElement,
    key: string,
    label: string,
    lines: readonly HTMLElement[],
    buttons: readonly HTMLButtonElement[],
    focus: HTMLButtonElement | undefined,
  ): void {
    // Read before the close hides it, since a hidden element scrolls nowhere.
    const scrolled = this.shown?.key === key ? this.lines.scrollTop : 0;
    this.close();
    this.root.setAttribute('aria-label', label);
    this.lines.replaceChildren(...lines);
    this.root.replaceChildren(this.lines, ...(buttons.length === 0 ? [] : [element('div', { className: 'hud-item-card__action', children: [...buttons] })]));
    setHidden(this.root, false);
    this.lines.scrollTop = scrolled;
    placeTip(this.root, anchor, this.root.parentElement ?? this.root);
    anchor.setAttribute('aria-expanded', 'true');
    this.shown = { key, anchor };
    if (focus !== undefined) (focus.disabled ? this.root : focus).focus();
  }

  /** Closes the card, handing the keyboard back to its part if the card held it. */
  close(): void {
    if (this.shown === undefined) return;
    const { anchor } = this.shown;
    this.shown = undefined;
    anchor.setAttribute('aria-expanded', 'false');
    const focused = this.root.contains(document.activeElement);
    setHidden(this.root, true);
    if (focused) anchor.focus();
    this.onClose();
  }
}

/**
 * An item's card: what its tip says, a button for the one thing a press can do with it, and Drop
 * beside it for a carried item. A bag piece the reader's role can wear has Compare, and a set piece
 * Who drops it, each adding its part of the tip to the card and taking it away again.
 */
export class ItemCard extends HUDCard {
  /** The parts of the tip the card's own item shows, which a card opened for another item starts without. */
  private parts: { itemId: string; compare: boolean; sources: boolean } | undefined;

  /** The item whose card is open. */
  get itemId(): string | undefined {
    return this.key;
  }

  /**
   * Opens the item's card beside `anchor`, the part it was pressed on, as `reader` reads it, and gives
   * its button the keyboard when `focus` says so. Opened again on the same item, its lines keep
   * where they were scrolled to, and its parts stay shown. `compares` offers Compare.
   */
  open(anchor: HTMLElement, item: ItemInstance, action: ItemAction, focus: boolean, reader: ItemReader, compares: boolean): void {
    if (this.parts?.itemId !== item.id) this.parts = { itemId: item.id, compare: false, sources: false };
    const parts = this.parts;
    const { drop, atCarrier } = action;
    const press = this.button(action.label, action.run);
    const toggle = (label: string, part: 'compare' | 'sources'): HTMLButtonElement => {
      const node = smallButton(label, () => {
        parts[part] = !parts[part];
        this.open(anchor, item, action, false, reader, compares);
        if (parts[part]) this.scrollToPart(part);
        this.root.querySelector<HTMLButtonElement>(`[data-part="${part}"]`)?.focus();
      });
      node.dataset.part = part;
      node.setAttribute('aria-pressed', String(parts[part]));
      return node;
    };
    const buttons = [
      ...(compares ? [toggle(t('Compare'), 'compare')] : []),
      ...(item.line === undefined ? [] : [toggle(t('Who drops it'), 'sources')]),
      ...(drop === undefined ? [] : [this.button(t('Drop'), drop)]),
      press,
    ];
    if (atCarrier !== undefined) {
      const there = this.button(atCarrier.label, atCarrier.run);
      if (atCarrier.ariaLabel !== undefined) there.setAttribute('aria-label', atCarrier.ariaLabel);
      buttons.push(there);
    }
    const lines = tipNodes(
      itemTip(item, action.warning === undefined ? {} : { warning: action.warning }, reader, { compare: compares && parts.compare, sources: parts.sources }),
    );
    this.present(anchor, item.id, itemTitle(item), lines, buttons, focus ? press : undefined);
  }

  /** Scrolls to the caption of a part just added, which in a short window lies under the lines in view. */
  private scrollToPart(part: 'compare' | 'sources'): void {
    // The comparison comes first and who drops the set last, each under a caption of its own.
    const caption = [...this.lines.querySelectorAll<HTMLElement>('.hud-tip__line--caption')].at(part === 'compare' ? 0 : -1);
    if (caption !== undefined) this.lines.scrollTop = caption.offsetTop - this.lines.offsetTop;
  }
}
