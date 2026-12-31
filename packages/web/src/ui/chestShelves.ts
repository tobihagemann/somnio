import { SOMNIO_PROTOCOL_CONSTANTS } from '@somnio/protocol';
import { SHELF_PRICES, chestPlaceNumber } from '@somnio/core';
import type { Chest, ChestedItem, Inventory } from '@somnio/core';
import type { ShownChest } from '@/client';
import { t, wholeNumber } from '@/i18n';
import { element, setHidden, smallButton } from './dom';
import { setTip } from './hudTooltip';
import { itemPart, partTip, stand, takingOut } from './itemPart';
import { itemTitle } from './itemText';
import type { ItemReader } from './itemText';
import { coinsMissing, priceButton } from './trades';

/** What the chest's panel reads. */
export interface ChestState {
  chest: ShownChest;
  inventory: Inventory;
  tradeLocked: boolean;
  /** Whether the Character window stands beside the panel, so an item can be dragged across. */
  beside: boolean;
  reader: ItemReader;
}

export interface ChestCallbacks {
  onBuyShelf: (shelf: number) => void;
  onOpenBag: () => void;
}

/** A chest as it shows until the server's answer arrives: its free shelf, empty. */
const NO_CHEST: Chest = { shelves: 1, items: [] };

/**
 * What the chest's panel shows: a tab for each shelf and one more for the next to buy, the places of the
 * shelf shown, and how an item moves. An item that lands on another shelf brings that shelf up. The
 * Character window takes the presses on the items (`CharacterWindow.takePresses`).
 *
 * The places are built once, and an item that still lies where it lay keeps its part, so a frame
 * arriving between the two clicks of a double click loses no press.
 */
export class ChestShelves {
  readonly tabs: HTMLElement;
  readonly root: HTMLElement;
  private readonly callbacks: ChestCallbacks;
  private readonly coarse: boolean;
  private readonly tabButtons: HTMLButtonElement[];
  private readonly unavailable: HTMLElement;
  private readonly filled: HTMLElement;
  private readonly held: HTMLElement;
  private readonly cells: readonly HTMLElement[];
  private readonly grid: HTMLElement;
  /** What the next shelf costs, over the places it would add. */
  private readonly offer: HTMLElement;
  private readonly hint: HTMLElement;
  private readonly fromBag: HTMLElement;
  private shelf = 0;
  private state: ChestState | undefined;

  /** `toTop` scrolls the panel up, as a shelf's tab is pressed. */
  constructor(callbacks: ChestCallbacks, coarse: boolean, toTop: () => void) {
    this.callbacks = callbacks;
    this.coarse = coarse;
    this.tabButtons = SHELF_PRICES.map((_, shelf) => {
      const tab = element('button', { className: 'hud-tab', attributes: { type: 'button', role: 'tab' } });
      tab.addEventListener('click', () => {
        this.showShelf(shelf);
        toTop();
      });
      return tab;
    });
    this.tabs = element('div', { className: 'hud-tabs', attributes: { role: 'tablist' }, children: this.tabButtons });
    this.unavailable = element('p', { className: 'service-text', text: t("Your chest won't open right now. Everything in it is safe.") });
    this.held = element('span');
    this.cells = Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.chestShelfPlaces }, () => element('div', { className: 'hud-place' }));
    this.grid = element('div', { className: 'hud-bag', attributes: { role: 'group' }, children: [...this.cells] });
    this.offer = element('div', { className: 'chest-offer' });
    this.hint = element('p', { className: 'form-note chest-hint' });
    this.fromBag = element('div', { className: 'service-actions', children: [smallButton(t('Put in from bag'), () => callbacks.onOpenBag(), 'main')] });
    const shelf = element('div', { className: 'chest-shelf', children: [this.grid, this.offer] });
    const shared = element('span', { text: t('All your dreamers share this chest.') });
    // A finger's low panel cuts off what stands under the shelf, and a swipe over an item moves the item, so the way to the bag stands over it.
    this.filled = element('div', {
      children: coarse
        ? [
            element('div', { className: 'chest-head', children: [this.held, this.fromBag] }),
            shelf,
            this.hint,
            element('p', { className: 'form-note chest-hint', children: [shared] }),
          ]
        : [element('p', { className: 'goods-note', children: [shared, this.held] }), shelf, this.hint, this.fromBag],
    });
    this.root = element('div', { children: [this.unavailable, this.filled] });
  }

  /** The shelf an item put in without a place goes on: the one shown, or the last one owned while the next is offered. */
  get shelfForItems(): number {
    const chest = this.state?.chest;
    return typeof chest === 'object' ? Math.min(this.shelf, chest.shelves - 1) : 0;
  }

  /** The chest opens on its first shelf. */
  open(): void {
    this.shelf = 0;
    this.state = undefined;
  }

  render(state: ChestState): void {
    const before = this.state;
    this.state = state;
    const reads = ({ chest, inventory, tradeLocked, beside }: ChestState): unknown[] => [chest, inventory.coins, tradeLocked, beside];
    if (before !== undefined && reads(before).every((read, index) => read === reads(state)[index])) return;
    this.followLanded(before?.chest, state.chest);
    this.draw(state);
  }

  private showShelf(shelf: number): void {
    this.shelf = shelf;
    if (this.state !== undefined) this.draw(this.state);
  }

  /** Brings up the shelf an item landed on, where none that moved landed on the one shown. */
  private followLanded(before: ShownChest, after: ShownChest): void {
    if (typeof before !== 'object' || typeof after !== 'object') return;
    const lay = new Map(before.items.map((chested) => [chested.item.id, chestPlaceNumber(chested)]));
    const landed = after.items.filter((chested) => lay.get(chested.item.id) !== chestPlaceNumber(chested));
    if (landed.length > 0 && landed.every(({ shelf }) => shelf !== this.shelf)) this.shelf = landed[0]!.shelf;
  }

  private draw({ chest, inventory, tradeLocked, beside }: ChestState): void {
    const broken = chest === 'unavailable';
    setHidden(this.unavailable, !broken);
    setHidden(this.filled, broken);
    setHidden(this.tabs, broken);
    if (broken) return;
    const { shelves, items } = chest ?? NO_CHEST;
    const next = Math.min(shelves, SHELF_PRICES.length - 1);
    this.shelf = Math.min(this.shelf, next);
    this.tabButtons.forEach((tab, shelf) => {
      const owned = shelf < shelves;
      setHidden(tab, shelf > next);
      tab.textContent = owned ? t('Shelf %@', String(shelf + 1)) : t('+ Shelf');
      tab.classList.toggle('chest-next', !owned);
      // An item carried over it brings the shelf up.
      if (owned) tab.dataset.shelf = String(shelf);
      else delete tab.dataset.shelf;
      tab.setAttribute('aria-selected', String(shelf === this.shelf));
    });
    const offered = this.shelf >= shelves;
    const shown = items.filter(({ shelf }) => shelf === this.shelf);
    this.held.textContent = offered || chest === undefined ? '' : t('%1$@ of %2$@', String(shown.length), String(this.cells.length));
    this.grid.classList.toggle('hud-bag--offered', offered);
    this.grid.setAttribute('aria-hidden', String(offered));
    this.grid.setAttribute('aria-label', t('Shelf %@', String(this.shelf + 1)));
    this.cells.forEach((cell, place) => {
      if (offered) cell.removeAttribute('data-chest');
      else cell.dataset.chest = String(chestPlaceNumber({ shelf: this.shelf, place }));
      this.fill(
        cell,
        shown.find((chested) => chested.place === place),
      );
    });
    setHidden(this.offer, !offered);
    this.offer.replaceChildren(...(offered ? this.offerParts(this.shelf, inventory, tradeLocked) : []));
    this.hint.textContent = this.hintText(beside);
    setHidden(this.fromBag, beside || (this.coarse && offered));
  }

  /** Shows the item in its place, by the part that shows it there already where there is one. */
  private fill(cell: HTMLElement, chested: ChestedItem | undefined): void {
    if (chested === undefined) {
      stand(cell, undefined);
      return;
    }
    const { item } = chested;
    const part = itemPart(item, { chest: chested }, itemTitle(item), undefined, cell.firstElementChild);
    setTip(part, (_nowMs, shift) => {
      const { inventory, reader } = this.state!;
      return partTip(item, takingOut(inventory, item), reader, { coarse: this.coarse, shift });
    });
    stand(cell, part);
  }

  private offerParts(shelf: number, inventory: Inventory, tradeLocked: boolean): HTMLElement[] {
    const coins = SHELF_PRICES[shelf]!;
    const missing = coinsMissing(coins, inventory.coins);
    return [
      element('p', { text: t('Another shelf holds %@ more items, for all your dreamers.', String(this.cells.length)) }),
      ...(missing === undefined ? [] : [element('p', { className: 'form-error', text: missing })]),
      priceButton(coins, t('Buy a shelf for %@c', wholeNumber(coins)), () => this.callbacks.onBuyShelf(shelf), tradeLocked || missing !== undefined),
    ];
  }

  private hintText(beside: boolean): string {
    if (this.coarse) return t('Tap an item here or in your bag to move it.');
    return beside ? t('Drag items across, or double-click them.') : t('Double-click an item here to take it out, and one in your bag to put it in.');
  }
}
