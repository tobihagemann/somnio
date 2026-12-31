import { EQUIP_SLOTS, SOMNIO_PROTOCOL_CONSTANTS } from '@somnio/protocol';
import type { EquipSlot, ProgressionMessage } from '@somnio/protocol';
import {
  NO_INVENTORY,
  bagHasRoom,
  baseItem,
  chestPlaceAt,
  droppableItem,
  equipSlot,
  fitsSlot,
  gearSlotRefusal,
  isBraceletSlot,
  itemAtPlace,
  mayWear,
  putInChest,
  salePrice,
  sellable,
  slotsFor,
  takeFromChest,
  unequipItem,
  staysWithDreamer,
} from '@somnio/core';
import type { Chest, Inventory, ItemInstance, People, ChestPlace } from '@somnio/core';
import { NO_PROGRESSION_MESSAGE, TAP_SLOP_PX } from '@/client';
import { t, wholeNumber } from '@/i18n';
import type { PageRect } from '@/scene/portraits';
import { AmountCard } from './amountCard';
import { hideFist, showFist } from './cursors';
import { element, picture, prefersReducedMotion, setHidden } from './dom';
import { HUDWindow, ItemCard } from './hudWindows';
import type { ItemAction } from './hudWindows';
import { placeBeside, setTip } from './hudTooltip';
import type { Tip } from './hudTooltip';
import { itemIcon } from './itemIcons';
import { itemPart, sourceKey, sourceOf, bagFull, partTip, stand, takingOut } from './itemPart';
import type { ItemSource, Refusal } from './itemPart';
import { comparable, idleText, itemTitle, levelRefusal, lineRefusal, slotName, readerOf } from './itemText';
import type { ItemReader } from './itemText';
import { fadeSpan } from './scrollFade';
import { statGroups } from './characterStats';

/** What a press in the Character window does. */
export interface CharacterCallbacks {
  onTellPurse: () => void;
  onEquip: (itemId: string, slot?: EquipSlot) => void;
  onUnequip: (slot: EquipSlot) => void;
  onMoveItem: (itemId: string, place: number) => void;
  /** `at` is where on the page a drag let the item go over the world, which it is thrown toward. */
  onDropItem: (itemId: string, at?: { clientX: number; clientY: number }) => void;
  onDropCoins: (amount: number) => void;
  /** Uses one of a stack in the bag up, as a firework is lit. */
  onUseItem: (itemId: string) => void;
  /** Sells an item from the bag to the shopkeeper whose panel is open. */
  onSell: (itemId: string) => void;
  /** Puts an item of the bag at a place in the chest whose panel is open, or on the shelf shown without one, or moves one of the chest there. */
  onPutInChest: (itemId: string, at?: ChestPlace) => void;
  /** Takes an item out of the chest into the bag, at `place` or, without one, where it finds room. */
  onTakeFromChest: (itemId: string, place?: number) => void;
  /** An item refused where the player put it, as the window says beside it. */
  onRefused: () => void;
}

/** What a press on an item reads besides what the player carries. */
export interface CharacterSituation {
  /** What the panel open at a carrier takes items of the bag for: a trader's sale, or a place in the chest. */
  carrier?: 'shop' | 'chest' | undefined;
  /** The chest while its panel is open, once it has arrived. */
  chest?: Chest | undefined;
  /** Whether a nightmare fights the player, which leaves them only their hands to change, or they lie fallen, which leaves them nothing (`gearSlotRefusal`). */
  inFight?: boolean;
  fallen?: boolean;
  /** Whether they stand under the open sky, where alone a firework goes up. */
  underSky?: boolean | undefined;
}

/** The window's tabs: a mouse's two, and a finger's three, the doll on a tab of its own. */
const CHARACTER_TABS = ['gear', 'items', 'stats'] as const;
export type CharacterTab = (typeof CHARACTER_TABS)[number];

/** The bag's columns, which the doll's places line up with: its outer places in the first and the last. `hud.css` sizes the window by the same count. */
const COLUMNS = { fine: 8, coarse: 6 } as const;

/** How far a press moves before it lifts what it carries, an item or an ability, in CSS pixels: a mouse's at once, a finger's past a tap. */
export const LIFT_SLOP_PX = { mouse: 4, other: TAP_SLOP_PX } as const;

/** How long an item carried over a tab waits there before the tab opens, so a finger can carry an item from Items to Gear. */
export const TAB_SPRING_MS = 450;

/** How long a refusal's line and its shake show. */
export const REFUSAL_MS = 1800;

/** A body's turn by a drag: radians per CSS pixel across. */
export const TURN_PER_PX = 0.012;

/** The body sways this far either side of its view, over this many seconds, and holds still this long after a drag turned it. */
const SWAY = { radians: (40 * Math.PI) / 180, periodMs: 14_000, pauseMs: 3500 } as const;

/**
 * Where each slot stands on the doll's grid, column and row from 1, in a window of `columns`:
 * the head, shoulders, chest, legs, and feet down the first column in the body's order, the neck, the
 * hands, and the bracelets down the last, the main and the off hand over the body's foot.
 */
function dollPlace(slot: EquipSlot, columns: number): [column: number, row: number] {
  switch (slot) {
    case 'head':
      return [1, 1];
    case 'shoulders':
      return [1, 2];
    case 'chest':
      return [1, 3];
    case 'legs':
      return [1, 4];
    case 'feet':
      return [1, 5];
    case 'neck':
      return [columns, 1];
    case 'hands':
      return [columns, 2];
    case 'bracelet1':
      return [columns, 3];
    case 'bracelet2':
      return [columns, 4];
    case 'mainHand':
      return [columns / 2, 5];
    case 'offHand':
      return [columns / 2 + 1, 5];
  }
}

/** A slot's name on its empty place, where either bracelet slot is a Bracelet. */
function placeName(slot: EquipSlot): string {
  return slotName(isBraceletSlot(slot) ? 'bracelet' : slot);
}

/** What an empty slot shows: its name, with why it cannot be filled now where a fight or a fall keeps it as it is. */
function emptyPlace(slot: EquipSlot, held: Refusal | undefined): HTMLElement {
  const name = element('span', { className: 'hud-place__name', text: placeName(slot) });
  return held === undefined ? name : setTip(name, () => ({ title: placeName(slot), warning: held.notice }));
}

/** An item pressed, from pointerdown until it is let go. It is carried (`lifted`) once the press moves past `LIFT_SLOP_PX`. */
interface Carry {
  pointerId: number;
  pointerType: string;
  item: ItemInstance;
  source: ItemSource;
  startX: number;
  startY: number;
  /** Where on the item it was taken, so the ghost keeps that offset from the pointer. */
  grabX: number;
  grabY: number;
  lifted: boolean;
  over: Element | undefined;
  tab: { node: HTMLElement; timer: ReturnType<typeof setTimeout> } | undefined;
}

/** What lies under the pointer for a carried item. */
type DropTarget =
  | { kind: 'slot'; node: HTMLElement; slot: EquipSlot }
  | { kind: 'place'; node: HTMLElement; place: number }
  | { kind: 'chest'; node: HTMLElement; at: ChestPlace }
  | { kind: 'tab'; node: HTMLElement }
  | { kind: 'world'; clientX: number; clientY: number }
  | { kind: 'none' };

/** What a mouse's double click or right click does with an item where it lies, and why it cannot now. */
interface Press {
  hint: string;
  refusal: Refusal | undefined;
  run: () => void;
}

/** The place a carried item is held over, where it is over one. */
function placeOf(target: DropTarget): HTMLElement | undefined {
  return target.kind === 'slot' || target.kind === 'place' || target.kind === 'chest' ? target.node : undefined;
}

/** Why the Moonstone goes neither onto the ground nor into the chest. */
function staysWithYou(): Refusal {
  return { caption: t('Stays with you'), notice: t('This stays with you.') };
}

function notWhileFallen(): Refusal {
  return { caption: t('Not while fallen'), notice: t('Not while you lie fallen.'), passing: true };
}

/** Why an item of the chest is neither worn nor thrown from there. */
function bagFirst(): Refusal {
  return { caption: t('Into your bag first'), notice: t('Put it in your bag first.') };
}

/**
 * The Character window, Diablo's, under the dreamer's name: their live body with the eleven slots round
 * it, the bag's places, the purse, and a tab of the whole totals the rules read. A mouse's tabs are
 * Items and Stats, with the purse beside them. A finger's are Gear, Items, and Stats, with the purse
 * under the bag.
 *
 * A mouse resting on an item shows its tip, and a double click or a right click does the one thing
 * there is to do with it (`pressOf`); a single click does nothing. A finger's tap opens the item's card. Either drags an item
 * between places and slots, or out onto the world to drop it, and an item carried over a tab opens
 * it. Dragging the body turns it, in this view alone.
 *
 * The window also has every press on an item of the chest, whose panel stands beside it
 * (`takePresses`), so an item is dragged between the two, and within the chest, by one hand.
 */
export class CharacterWindow {
  readonly window: HUDWindow;
  /** Where the scene draws the dreamer's body, on the canvas under the window. */
  readonly body: HTMLElement;
  /** The page the body is laid on. It scrolls in a short window, and the body shows only where it does. */
  readonly bodyPage: HTMLElement;
  readonly card: ItemCard;
  /** What asks how many coins to drop, beside the purse. */
  readonly amountCard: AmountCard;
  /** A refusal's line, beside the part refused. */
  readonly notice: HTMLElement;
  /** What follows the pointer while an item is carried. */
  readonly ghost: HTMLElement;
  /** The ghost's caption saying where the carried item cannot go. */
  private readonly ghostRefusal: HTMLElement;

  private readonly callbacks: CharacterCallbacks;
  private readonly coarse: boolean;
  private readonly columns: number;
  private readonly onLift: () => void;
  private readonly tabs = new Map<CharacterTab, HTMLButtonElement>();
  private readonly pages = new Map<CharacterTab, HTMLElement>();
  private readonly purse: HTMLButtonElement;
  private readonly purseAmount: HTMLElement;
  private readonly places: Record<EquipSlot, HTMLElement>;
  private readonly cells: HTMLElement[];
  private readonly stats: HTMLElement;
  private readonly reducedMotion: boolean;
  private tab: CharacterTab;
  private inventory: Inventory = NO_INVENTORY;
  private progression: ProgressionMessage = NO_PROGRESSION_MESSAGE;
  private situation: CharacterSituation = {};
  private people: People | undefined;
  /** The panel that shows the chest's items. */
  private chestPanel: HTMLElement | undefined;
  /** What the window last rendered from. */
  private shown: readonly unknown[] | undefined;
  /** The totals the Stats tab last showed, by line, so one that changed since is marked. */
  private shownStats: Map<string, string> | undefined;
  private statsStale = true;
  private carry: Carry | undefined;
  /** A press that lifted its item is no click on it. */
  private swallowClick = false;
  private lastPointerType = '';
  private refusal: { anchor: HTMLElement; timer: ReturnType<typeof setTimeout> } | undefined;
  private turn = { radians: 0, swayFromMs: 0, pausedUntilMs: 0 };
  private turning: { pointerId: number; x: number; radians: number } | undefined;
  private hole: string | undefined;
  private readonly now: () => number;

  /** `onCardClose` hears of either card closing, and `onLift` when an item is lifted, so the HUD's tip gives way to it. */
  constructor(
    callbacks: CharacterCallbacks,
    coarse: boolean,
    onClose: () => void,
    onCardClose: () => void,
    onLift: () => void,
    now: () => number,
    signal: AbortSignal,
  ) {
    this.callbacks = callbacks;
    this.coarse = coarse;
    this.columns = coarse ? COLUMNS.coarse : COLUMNS.fine;
    this.onLift = onLift;
    this.now = now;
    this.reducedMotion = prefersReducedMotion();
    this.turn.swayFromMs = now();
    this.card = new ItemCard(onCardClose, signal);
    this.amountCard = new AmountCard((amount) => callbacks.onDropCoins(amount), onCardClose, coarse, signal);
    this.notice = element('div', { className: 'fantasy-panel fantasy-panel--thin hud-tip hud-notice hidden', attributes: { role: 'status' } });
    this.ghost = element('div', { className: 'hud-ghost hidden', attributes: { 'aria-hidden': 'true' } });
    this.ghostRefusal = element('span', { className: 'hud-ghost__caption hud-ghost__caption--refuse' });

    this.body = element('div', {
      className: 'hud-body cursor-open',
      attributes: { role: 'img', 'aria-label': t('Your dreamer, wearing what is equipped. Drag to turn.') },
    });
    this.body.style.gridColumn = `2 / ${this.columns}`;
    this.body.style.gridRow = '1 / 6';
    this.body.addEventListener('pointerdown', (event) => this.startTurn(event));
    const places: Partial<Record<EquipSlot, HTMLElement>> = {};
    for (const slot of EQUIP_SLOTS) {
      const place = element('div', { className: 'hud-place hud-place--slot', attributes: { 'data-slot': slot } });
      const [column, row] = dollPlace(slot, this.columns);
      place.style.gridColumn = String(column);
      place.style.gridRow = String(row);
      places[slot] = place;
    }
    this.places = places as Record<EquipSlot, HTMLElement>;
    const doll = element('div', { className: 'hud-doll', children: [this.body, ...EQUIP_SLOTS.map((slot) => this.places[slot])] });

    this.purseAmount = element('strong');
    this.purse = setTip(
      element('button', {
        className: 'hud-purse',
        attributes: { type: 'button', 'aria-haspopup': 'dialog', 'aria-expanded': 'false' },
        children: [picture('/assets/UI/Kit/coins.png'), this.purseAmount],
      }),
      () => this.purseTip(),
    );
    const { purse } = this;
    purse.addEventListener('click', (event) => this.pressPurse(event));
    purse.addEventListener('dblclick', (event) => {
      if (!event.shiftKey) callbacks.onTellPurse();
    });
    this.cells = Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxBagItems }, (_, place) =>
      element('div', { className: 'hud-place', attributes: { 'data-place': place } }),
    );
    const grid = element('div', { className: 'hud-bag', attributes: { role: 'group', 'aria-label': t('Bag') }, children: this.cells });
    this.stats = element('div', { className: 'hud-stats' });

    const pages: [CharacterTab, string, Node[]][] = coarse
      ? [
          ['gear', t('Gear'), [doll]],
          ['items', t('Items'), [grid, purse]],
          ['stats', t('Stats'), [this.stats]],
        ]
      : [
          ['items', t('Items'), [doll, grid]],
          ['stats', t('Stats'), [this.stats]],
        ];
    this.tab = pages[0]![0];
    for (const [id, label, children] of pages) {
      const page = element('div', { className: 'hud-page fantasy-scroll', attributes: { role: 'tabpanel', 'aria-label': label }, children });
      const tab = element('button', { className: 'hud-tab', text: label, attributes: { type: 'button', role: 'tab', 'data-tab': id } });
      tab.addEventListener('click', () => this.showTab(id));
      this.tabs.set(id, tab);
      this.pages.set(id, page);
    }
    this.bodyPage = doll.parentElement!;
    const tablist = element('div', { className: 'hud-tabs', attributes: { role: 'tablist' }, children: [...this.tabs.values()] });
    const top = element('div', { className: 'hud-window__top', children: coarse ? [tablist] : [tablist, purse] });
    this.window = new HUDWindow(t('Character'), onClose, [top, ...this.pages.values()]);
    this.window.root.classList.add('hud-window--character');
    // On a mouse an item's tip stands beside the window, top level with the item, with what its slot holds beside it.
    if (!coarse) this.window.root.setAttribute('data-tip-beside', '');
    this.showTab(this.tab);

    this.listen(this.window.root);
    window.addEventListener('pointermove', (event) => this.move(event), { signal });
    window.addEventListener('pointerup', (event) => this.release(event, false), { signal });
    window.addEventListener('pointercancel', (event) => this.release(event, true), { signal });
    // A window that loses the focus may never see the press let go.
    window.addEventListener('blur', () => this.letGo(), { signal });
    signal.addEventListener('abort', () => {
      if (this.carry?.tab !== undefined) clearTimeout(this.carry.tab.timer);
      this.clearRefusal();
    });
  }

  get root(): HTMLElement {
    return this.window.root;
  }

  /** Takes the presses on the chest's items, which the carrier's panel shows. */
  takePresses(panel: HTMLElement): void {
    this.chestPanel = panel;
    this.listen(panel);
  }

  private listen(root: HTMLElement): void {
    root.addEventListener('pointerdown', (event) => this.press(event));
    root.addEventListener('click', (event) => this.click(event));
    root.addEventListener('dblclick', (event) => this.act(event));
    root.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      if (this.lastPointerType === 'mouse') this.act(event);
    });
  }

  /**
   * `people` is the player's, `undefined` for one this build does not know. The carrier's panel renders
   * before this window, which finds the chest's parts there.
   */
  render(inventory: Inventory, progression: ProgressionMessage, people: People | undefined, situation: CharacterSituation = {}): void {
    // The shell renders on every `energy` frame. An item rebuilt between the two clicks of a double
    // click, or while it holds the keyboard focus, would lose the press.
    const { carrier, chest, inFight, fallen, underSky } = situation;
    const reads = [inventory, progression, people, carrier, chest, inFight, fallen, underSky];
    if (this.shown?.every((read, index) => read === reads[index]) === true) return;
    this.shown = reads;
    this.inventory = inventory;
    this.progression = progression;
    this.people = people;
    this.situation = situation;
    const opened = this.card.itemId;
    const refocus = this.card.root.contains(document.activeElement);
    const items = new Map<string, HTMLButtonElement>();

    this.purseAmount.textContent = wholeNumber(inventory.coins);
    this.purse.setAttribute('aria-label', `${t('Your purse')}: ${wholeNumber(inventory.coins)}`);
    this.amountCard.follow(this.dropsCoins ? inventory.coins : 0);
    for (const slot of EQUIP_SLOTS) {
      const item = inventory.equipped[slot];
      const place = this.places[slot];
      const held = this.heldRefusal(slot);
      stand(place, item === undefined ? emptyPlace(slot, held) : this.itemButton(item, { slot }, place.firstElementChild, items));
      place.classList.toggle('hud-place--empty', item === undefined);
      place.classList.toggle('hud-place--held', held !== undefined);
    }
    this.cells.forEach((cell, place) => {
      const item = itemAtPlace(inventory, place);
      stand(cell, item === undefined ? undefined : this.itemButton(item, { place }, cell.firstElementChild, items));
    });
    this.statsStale = true;
    if (this.tab === 'stats') this.showStats();
    if (this.carry?.lifted === true) this.markCarry(this.carry);

    // An item whose card was open keeps it open where it now stands, and one that has gone takes it with it.
    if (opened === undefined) return;
    const reopen = items.get(opened) ?? this.chestPanel?.querySelector<HTMLButtonElement>(`button[data-item="${CSS.escape(opened)}"]`) ?? undefined;
    if (reopen === undefined) this.card.close();
    else this.openCard(reopen, refocus);
  }

  /** How far the body is turned from its usual view, in radians: by a drag, and by a slow sway while no drag has turned it for a while. */
  bodyTurn(nowMs: number): number {
    if (this.reducedMotion || this.turning !== undefined || nowMs < this.turn.pausedUntilMs) return this.turn.radians;
    return this.turn.radians + SWAY.radians * Math.sin(((nowMs - this.turn.swayFromMs) / SWAY.periodMs) * 2 * Math.PI);
  }

  /**
   * Leaves the window's plate open over the body's rect, so the body the scene draws on the canvas
   * under it shows. `body` is the part of the body's rect on the page that shows, empty while none does.
   * Where the page fades out at its foot (`.fantasy-scroll`), the plate closes over the body by the same fade (`fadeSpan`).
   */
  openBodyHole(body: PageRect): void {
    const frame = this.root.getBoundingClientRect();
    let hole: number[] | undefined;
    if (body.width > 0 && body.height > 0) {
      const { from, to } = fadeSpan(this.bodyPage);
      const over = this.bodyPage.getBoundingClientRect().bottom - (body.top + body.height);
      hole = [body.left - frame.left, body.top - frame.top, body.width, body.height, from - over, to - over].map(Math.round);
    }
    const shown = JSON.stringify(hole ?? null);
    if (shown === this.hole) return;
    this.hole = shown;
    const names = ['--hud-hole-left', '--hud-hole-top', '--hud-hole-width', '--hud-hole-height', '--hud-hole-fade-from', '--hud-hole-fade-to'];
    names.forEach((name, index) => {
      if (hole === undefined) this.root.style.removeProperty(name);
      else this.root.style.setProperty(name, `${hole[index]}px`);
    });
  }

  /** Lets go of an item carried, back where it lay. Reports whether one was. */
  cancelCarry(): boolean {
    const carry = this.carry;
    if (carry === undefined) return false;
    this.endCarry(carry);
    return carry.lifted;
  }

  /** As the window closes: its card, a press on an item or the body, and a refusal's line go with it. */
  closed(): void {
    this.card.close();
    this.amountCard.close();
    this.letGo();
    this.clearRefusal();
  }

  showTab(id: CharacterTab): void {
    this.tab = id;
    for (const [tabId, tab] of this.tabs) {
      tab.setAttribute('aria-selected', String(tabId === id));
      setHidden(this.pages.get(tabId)!, tabId !== id);
    }
    if (id === 'stats') this.showStats();
  }

  /** Shows the totals, marking each that changed since they were last shown. */
  private showStats(): void {
    if (!this.statsStale) return;
    this.statsStale = false;
    const before = this.shownStats;
    const now = new Map<string, string>();
    this.stats.replaceChildren(
      ...statGroups(this.inventory, this.progression, this.people).map((group) =>
        element('section', {
          className: 'hud-stats__group',
          children: [
            element('h3', { className: 'hud-stats__title', text: group.title }),
            ...group.rows.map(({ key, label, value, note, long, off }) => {
              now.set(key, value);
              const changed = before !== undefined && before.has(key) && before.get(key) !== value;
              const modifiers = [changed ? ' hud-stat--changed' : '', long ? ' hud-stat--long' : '', off ? ' hud-stat--off' : ''].join('');
              return element('div', {
                className: `hud-stat${modifiers}`,
                attributes: { 'data-stat': key },
                children: [
                  element('span', { className: 'hud-stat__label', text: label }),
                  element('strong', { className: 'hud-stat__value', text: value }),
                  ...(note === undefined ? [] : [element('span', { className: 'hud-stat__note', text: note })]),
                ],
              });
            }),
          ],
        }),
      ),
    );
    this.shownStats = now;
  }

  /**
   * An item's part of the window (`itemPart`) with its tip, the part that shows it there already where
   * `shown` is that. One worn that adds nothing is idle, its name saying why (`idleText`), and one in a slot
   * that cannot be changed now says why as well.
   */
  private itemButton(item: ItemInstance, source: ItemSource, shown: Element | null, items: Map<string, HTMLButtonElement>): HTMLButtonElement {
    const worn = 'slot' in source;
    const idle = worn ? idleText(item, this.progression.level) : undefined;
    const name = worn ? t('%1$@: %2$@', slotName(source.slot), itemTitle(item)) : itemTitle(item);
    const node = itemPart(item, source, name, idle, shown);
    const held = worn ? this.heldRefusal(source.slot) : undefined;
    if (held === undefined) node.removeAttribute('aria-description');
    else node.setAttribute('aria-description', held.notice);
    const press = this.pressOf(item, source);
    setTip(node, (_nowMs, shift) => partTip(item, press, this.reader, { coarse: this.coarse, worn, shift }));
    items.set(item.id, node);
    return node;
  }

  private itemAt(source: ItemSource): ItemInstance | undefined {
    if ('chest' in source) return this.situation.chest?.items.find(({ shelf, place }) => shelf === source.chest.shelf && place === source.chest.place)?.item;
    return 'slot' in source ? this.inventory.equipped[source.slot] : itemAtPlace(this.inventory, source.place);
  }

  /** The part that shows the item lying at the source, in this window or on the chest's shelf shown. */
  private partAt(source: ItemSource): HTMLElement | undefined {
    const root = 'chest' in source ? this.chestPanel : this.root;
    return root?.querySelector<HTMLElement>(`[data-source="${sourceKey(source)}"]`) ?? undefined;
  }

  private itemNodeOf(target: EventTarget | null): { node: HTMLButtonElement; source: ItemSource; item: ItemInstance } | undefined {
    const node = target instanceof Element ? target.closest<HTMLButtonElement>('button[data-item]') : null;
    const source = node === null ? undefined : sourceOf(node);
    const item = source === undefined ? undefined : this.itemAt(source);
    return node === null || source === undefined || item === undefined ? undefined : { node, source, item };
  }

  /** Whether the player has coins to drop, and stands, as a throw asks. */
  private get dropsCoins(): boolean {
    return this.inventory.coins > 0 && this.situation.fallen !== true;
  }

  private purseTip(): Tip {
    const { coins } = this.inventory;
    return {
      title: t('Your purse'),
      lines: [coins === 1 ? t('1 coin') : t('%@ coins', wholeNumber(coins)), ...(this.coarse || !this.dropsCoins ? [] : [t('Shift-click to drop some.')])],
    };
  }

  /** Shift and a click, a finger's tap, or Enter opens the card that asks how many coins to drop, and a second press closes it. */
  private pressPurse(event: MouseEvent): void {
    const byKey = event.detail === 0;
    if (!byKey && !event.shiftKey && !this.coarse) return;
    if (this.amountCard.key !== undefined) this.amountCard.close();
    else if (this.dropsCoins) this.amountCard.open(this.purse, this.inventory.coins, byKey);
  }

  /** Whether an item in the bag sells to the shopkeeper whose panel is open. */
  private sellsAtShop(item: ItemInstance): boolean {
    return this.situation.carrier === 'shop' && sellable(item);
  }

  /** Why the slot cannot be changed now, in a fight or fallen, whatever it wears (`gearSlotRefusal`). */
  private heldRefusal(slot: EquipSlot): Refusal | undefined {
    switch (gearSlotRefusal(slot, this.situation.inFight === true, this.situation.fallen === true)) {
      case 'fallen':
        return notWhileFallen();
      case 'fight':
        return { caption: t('Not in a fight'), notice: t('Not while a nightmare fights you.'), passing: true };
      case undefined:
        return undefined;
    }
  }

  /** Why the item of the bag cannot go into the chest whose panel is open: it stays with its Healer, or the chest is full. */
  private chestRefusal(item: ItemInstance): Refusal | undefined {
    const { chest } = this.situation;
    if (staysWithDreamer(item.baseId)) return staysWithYou();
    if (chest === undefined || putInChest(this.inventory, chest, item.id, 0) !== undefined) return undefined;
    return { caption: t('Chest full'), notice: t('Your chest is full.'), passing: true };
  }

  /**
   * What a double click or a right click does with the item, one thing by where it lies and what is open: a worn one
   * is put away, and one of the chest taken out. One of the bag is sold at the shop if the shopkeeper buys
   * it, put on the chest's shelf shown, and else used up, or worn, a bracelet on a free wrist, else the first.
   * `undefined` for one of the bag while the chest has not arrived.
   */
  private pressOf(item: ItemInstance, source: ItemSource): Press | undefined {
    if ('chest' in source) return { ...takingOut(this.inventory, item), run: () => this.callbacks.onTakeFromChest(item.id) };
    if ('slot' in source) {
      const refusal = this.heldRefusal(source.slot) ?? (bagHasRoom(this.inventory) ? undefined : bagFull());
      return { hint: t('Right-click or double-click to unequip.'), refusal, run: () => this.callbacks.onUnequip(source.slot) };
    }
    if (this.sellsAtShop(item)) return { hint: t('Right-click or double-click to sell.'), refusal: undefined, run: () => this.callbacks.onSell(item.id) };
    if (this.situation.carrier === 'chest') {
      if (this.situation.chest === undefined) return undefined;
      return {
        hint: t('Right-click or double-click to put it in the chest.'),
        refusal: this.chestRefusal(item),
        run: () => this.callbacks.onPutInChest(item.id),
      };
    }
    if (baseItem(item.baseId).use !== undefined) {
      return { hint: t('Right-click or double-click to light one.'), refusal: this.useRefusal(), run: () => this.callbacks.onUseItem(item.id) };
    }
    return { hint: t('Right-click or double-click to equip.'), refusal: this.equipRefusal(item), run: () => this.callbacks.onEquip(item.id) };
  }

  /** Why the reader cannot light a firework now; `undefined` where they can. */
  private useRefusal(): Refusal | undefined {
    if (this.situation.fallen === true) return notWhileFallen();
    return this.situation.underSky === true ? undefined : { caption: t('Open sky only'), notice: t('Only under the open sky.'), passing: true };
  }

  /**
   * Why the reader cannot wear the item in the slot, as `mayWear` rules it: an item to use up, which
   * goes in none, another role's set piece, a slot its base does not fit, a weapon in the off hand of
   * anyone but a Twinblade, or a level they have not reached, and else a fight or a fall, which keeps the
   * slot as it is (`heldRefusal`); `undefined` where they can.
   */
  private wearRefusal(item: ItemInstance, slot: EquipSlot | undefined): Refusal | undefined {
    const { role, spec, level } = this.progression;
    const kind = baseItem(item.baseId).slot;
    if (slot === undefined || kind === undefined) return { caption: t('Not for wearing'), notice: t("You can't wear this.") };
    if (mayWear(item, slot, role, spec, level)) return this.heldRefusal(slot);
    if (item.line !== undefined && item.line !== role) return lineRefusal(item.line);
    if (!slotsFor(item.baseId).includes(slot)) {
      const fits = slotName(kind);
      return { caption: t('%@ only', fits), notice: t('Fits only the %@ slot.', fits) };
    }
    if (!fitsSlot(item.baseId, slot, spec)) return { caption: t('Twinblades only'), notice: t('Only Twinblades can hold a weapon in the off hand.') };
    return levelRefusal(item.requiredLevel);
  }

  /** Why the reader cannot put the item on where equipping it puts it (`equipSlot`); `undefined` where they can. */
  private equipRefusal(item: ItemInstance): Refusal | undefined {
    return this.wearRefusal(item, equipSlot(this.inventory.equipped, item.baseId, this.progression.spec));
  }

  /**
   * Why the carried item cannot go into the slot: it lies in the chest, the reader cannot wear it there, or,
   * carried from another slot, cannot wear the item the slot holds in the slot it leaves; `undefined` where it goes.
   */
  private slotRefusal({ item, source }: Carry, slot: EquipSlot): Refusal | undefined {
    if ('chest' in source) return bagFirst();
    const there = this.inventory.equipped[slot];
    return this.wearRefusal(item, slot) ?? ('slot' in source && there !== undefined ? this.wearRefusal(there, source.slot) : undefined);
  }

  /**
   * What the item's card offers: Unequip on a worn one, Take out on one in the chest, and on one in the
   * bag Equip, or for one to use up what using it does, with Drop for a droppable one, and Sell at the shop
   * for one the shopkeeper buys or Put in chest at the chest. What cannot be done now is grayed, with the reason.
   */
  private actionFor(item: ItemInstance, source: ItemSource): ItemAction {
    const offer = (label: string, refusal: Refusal | undefined, run: () => void): ItemAction => ({
      label,
      run: refusal === undefined ? run : undefined,
      warning: refusal?.notice,
    });
    if (!('place' in source)) {
      const { refusal, run } = this.pressOf(item, source)!;
      return offer('slot' in source ? t('Unequip') : t('Take out'), refusal, run);
    }
    const drop = droppableItem(this.inventory, item.id) === undefined ? {} : { drop: () => this.callbacks.onDropItem(item.id) };
    const own =
      baseItem(item.baseId).use === undefined
        ? offer(t('Equip'), this.equipRefusal(item), () => this.callbacks.onEquip(item.id))
        : offer(t('Light one'), this.useRefusal(), () => this.callbacks.onUseItem(item.id));
    if (this.sellsAtShop(item)) {
      const coins = wholeNumber(salePrice(item));
      const ariaLabel = t('Sell %1$@ for %2$@c', itemTitle(item), coins);
      return { ...own, ...drop, atCarrier: { label: t('Sell for %@c', coins), ariaLabel, run: () => this.callbacks.onSell(item.id) } };
    }
    if (this.situation.chest === undefined || staysWithDreamer(item.baseId)) return { ...own, ...drop };
    const put = offer(t('Put in chest'), this.chestRefusal(item), () => this.callbacks.onPutInChest(item.id));
    const warning = [own.warning, put.warning].filter((said) => said !== undefined).join(' ');
    return { ...own, ...drop, atCarrier: put, warning: warning === '' ? undefined : warning };
  }

  private openCard(node: HTMLButtonElement, focus: boolean): void {
    const source = sourceOf(node);
    const item = source === undefined ? undefined : this.itemAt(source);
    if (source === undefined || item === undefined) return;
    const reader = this.reader;
    this.card.open(node, item, this.actionFor(item, source), focus, reader, !('slot' in source) && comparable(item, reader));
  }

  /** The dreamer as an item's tip reads them. */
  private get reader(): ItemReader {
    return readerOf(this.progression, this.people, this.inventory);
  }

  /** A finger's tap, or Enter, opens an item's card, and a second closes it. A mouse's single click does nothing. */
  private click(event: MouseEvent): void {
    const pressed = this.itemNodeOf(event.target);
    if (pressed === undefined) return;
    if (this.swallowClick) {
      this.swallowClick = false;
      return;
    }
    const keyboard = event.detail === 0;
    if (!keyboard && this.lastPointerType === 'mouse') return;
    if (this.card.itemId === pressed.item.id) this.card.close();
    else this.openCard(pressed.node, keyboard);
  }

  /** A mouse's double click or right click does the one thing there is to do with the item (`pressOf`), or is refused beside it. */
  private act(event: MouseEvent): void {
    if (this.lastPointerType !== 'mouse') return;
    const pressed = this.itemNodeOf(event.target);
    if (pressed === undefined) return;
    this.card.close();
    const { item, source, node } = pressed;
    const press = this.pressOf(item, source);
    if (press === undefined) return;
    if (press.refusal === undefined) press.run();
    else this.refuse(node.parentElement ?? node, press.refusal.notice);
  }

  private press(event: PointerEvent): void {
    this.lastPointerType = event.pointerType;
    this.swallowClick = false;
    const pressed = event.button === 0 && this.carry === undefined ? this.itemNodeOf(event.target) : undefined;
    if (pressed === undefined) return;
    const rect = pressed.node.getBoundingClientRect();
    this.carry = {
      pointerId: event.pointerId,
      pointerType: event.pointerType,
      item: pressed.item,
      source: pressed.source,
      startX: event.clientX,
      startY: event.clientY,
      grabX: event.clientX - rect.left,
      grabY: event.clientY - rect.top,
      lifted: false,
      over: undefined,
      tab: undefined,
    };
    showFist(event.pointerType);
  }

  private move(event: PointerEvent): void {
    if (this.turning?.pointerId === event.pointerId) {
      this.turn.radians = this.turning.radians + (event.clientX - this.turning.x) * TURN_PER_PX;
      return;
    }
    const carry = this.carry;
    if (carry?.pointerId !== event.pointerId) return;
    if (!carry.lifted) {
      const slop = carry.pointerType === 'mouse' ? LIFT_SLOP_PX.mouse : LIFT_SLOP_PX.other;
      if (Math.hypot(event.clientX - carry.startX, event.clientY - carry.startY) <= slop) return;
      this.lift(carry);
    }
    this.ghost.style.transform = `translate3d(${event.clientX - carry.grabX}px, ${event.clientY - carry.grabY}px, 0)`;
    this.hover(carry, this.targetAt(event.clientX, event.clientY));
  }

  private release(event: PointerEvent, canceled: boolean): void {
    if (this.turning?.pointerId === event.pointerId) {
      this.endTurn();
      return;
    }
    const carry = this.carry;
    if (carry?.pointerId !== event.pointerId) return;
    this.endCarry(carry);
    if (!carry.lifted) return;
    this.swallowClick = true;
    if (!canceled) this.drop(carry, this.targetAt(event.clientX, event.clientY));
  }

  /** The item leaves its place for the ghost; it dims there, and every slot its base fits shows it would take it. */
  private lift(carry: Carry): void {
    carry.lifted = true;
    this.card.close();
    this.clearRefusal();
    this.onLift();
    const from = this.partAt(carry.source)?.getBoundingClientRect();
    this.ghost.className = `hud-ghost hud-rarity--${carry.item.rarity}`;
    this.ghost.style.width = `${from?.width ?? 0}px`;
    this.ghost.style.height = `${from?.height ?? 0}px`;
    this.ghost.replaceChildren(
      itemIcon(carry.item),
      element('span', { className: 'hud-ghost__caption hud-ghost__caption--drop', text: t('Drop') }),
      this.ghostRefusal,
    );
    this.markCarry(carry);
  }

  private markCarry(carry: Carry): void {
    this.partAt(carry.source)?.classList.add('hud-item--lifted');
    for (const slot of EQUIP_SLOTS) if (this.slotRefusal(carry, slot) === undefined) this.places[slot].classList.add('hud-place--fits');
  }

  private endCarry(carry: Carry): void {
    this.carry = undefined;
    hideFist();
    if (carry.tab !== undefined) clearTimeout(carry.tab.timer);
    if (!carry.lifted) return;
    setHidden(this.ghost, true);
    for (const root of [this.root, this.chestPanel]) {
      for (const node of root?.querySelectorAll('.hud-item--lifted, .hud-place--fits, .hud-place--over, .hud-place--refuse') ?? []) {
        node.classList.remove('hud-item--lifted', 'hud-place--fits', 'hud-place--over', 'hud-place--refuse');
      }
    }
  }

  /** Ends a press on an item or the body, whichever is held. */
  private letGo(): void {
    this.cancelCarry();
    if (this.turning !== undefined) this.endTurn();
  }

  private targetAt(x: number, y: number): DropTarget {
    const under = document.elementFromPoint(x, y);
    if (under === null) return { kind: 'none' };
    const within = this.root.contains(under);
    const slotPlace = within ? under.closest<HTMLElement>('[data-slot]') : null;
    const slot = EQUIP_SLOTS.find((known) => known === slotPlace?.dataset.slot);
    if (slotPlace !== null && slot !== undefined) return { kind: 'slot', node: slotPlace, slot };
    const cell = within ? under.closest<HTMLElement>('[data-place]') : null;
    if (cell !== null) return { kind: 'place', node: cell, place: Number(cell.dataset.place) };
    const chested = under.closest<HTMLElement>('[data-chest]');
    if (chested !== null) return { kind: 'chest', node: chested, at: chestPlaceAt(Number(chested.dataset.chest)) };
    const tab = under.closest<HTMLElement>(within ? '[data-tab]' : '[data-shelf]');
    if (tab !== null) return { kind: 'tab', node: tab };
    // The play field is the world's canvas, and nothing else on the page is a canvas the pointer meets.
    return under instanceof HTMLCanvasElement ? { kind: 'world', clientX: x, clientY: y } : { kind: 'none' };
  }

  /** Marks where the carried item would go, says on the ghost where it would not, and opens a tab it is held over. */
  private hover(carry: Carry, target: DropTarget): void {
    const node = placeOf(target);
    const refusal = this.refusalAt(carry, target);
    const fits = refusal === undefined;
    if (refusal !== undefined && this.ghostRefusal.textContent !== refusal.caption) this.ghostRefusal.textContent = refusal.caption;
    if (node !== carry.over) {
      carry.over?.classList.remove('hud-place--over', 'hud-place--refuse');
      node?.classList.add(fits ? 'hud-place--over' : 'hud-place--refuse');
      carry.over = node;
    }
    this.ghost.classList.toggle('hud-ghost--world', target.kind === 'world' && fits);
    this.ghost.classList.toggle('hud-ghost--refuse', !fits);
    const tab = target.kind === 'tab' && target.node.getAttribute('aria-selected') !== 'true' ? target.node : undefined;
    if (tab === carry.tab?.node) return;
    if (carry.tab !== undefined) clearTimeout(carry.tab.timer);
    const open = (opened: HTMLElement): void => {
      opened.click();
      // The shelf brought up may be the one the item was lifted from, its part made anew.
      this.markCarry(carry);
    };
    carry.tab = tab === undefined ? undefined : { node: tab, timer: setTimeout(() => open(tab), TAB_SPRING_MS) };
  }

  /**
   * Why the carried item cannot go where it is held, which both the ghost and the letting go read.
   * A slot refuses an item the reader cannot wear there (`slotRefusal`). A bag place refuses a worn
   * item while a fight or a fall keeps its slot, when the item there would take its slot but the reader
   * cannot wear it, or when the bag is full and the item there does not fit its slot. It refuses an item
   * of the chest when the bag has no room for it. A place in the chest refuses a worn item, one that
   * stays, and any other of the bag once the chest is full. The world refuses an item that stays, one of
   * the chest, and a worn one while a fight or a fall keeps its slot.
   */
  private refusalAt(carry: Carry, target: DropTarget): Refusal | undefined {
    const { item, source } = carry;
    switch (target.kind) {
      case 'slot':
        return this.slotRefusal(carry, target.slot);
      case 'place': {
        if ('chest' in source) {
          const { chest } = this.situation;
          const goes = chest === undefined || takeFromChest(this.inventory, chest, item.id, target.place) !== undefined;
          return goes ? undefined : bagFull();
        }
        const { role, spec, level } = this.progression;
        const held = 'slot' in source ? this.heldRefusal(source.slot) : undefined;
        if (held !== undefined) return held;
        if (!('slot' in source) || unequipItem(this.inventory, role, spec, level, source.slot, target.place) !== undefined) return undefined;
        const there = itemAtPlace(this.inventory, target.place);
        const swapRefusal = there !== undefined && fitsSlot(there.baseId, source.slot, spec) ? this.wearRefusal(there, source.slot) : undefined;
        return swapRefusal ?? bagFull();
      }
      case 'chest':
        if ('slot' in source) return { caption: t('Take it off first'), notice: t('Take it off first.') };
        return 'chest' in source ? undefined : this.chestRefusal(item);
      case 'world': {
        if ('chest' in source) return bagFirst();
        const held = 'slot' in source ? this.heldRefusal(source.slot) : undefined;
        if (held !== undefined) return held;
        return droppableItem(this.inventory, item.id) === undefined ? staysWithYou() : undefined;
      }
      case 'tab':
      case 'none':
        return undefined;
    }
  }

  private drop(carry: Carry, target: DropTarget): void {
    const { item, source } = carry;
    const refusal = this.refusalAt(carry, target);
    if (refusal !== undefined) {
      this.refuse(placeOf(target) ?? this.partAt(source)?.parentElement ?? this.root, refusal.notice);
      return;
    }
    switch (target.kind) {
      case 'slot':
        if (!('slot' in source) || source.slot !== target.slot) this.callbacks.onEquip(item.id, target.slot);
        return;
      case 'place':
        if ('chest' in source) this.callbacks.onTakeFromChest(item.id, target.place);
        else if (!('place' in source) || source.place !== target.place) this.callbacks.onMoveItem(item.id, target.place);
        return;
      case 'chest':
        this.callbacks.onPutInChest(item.id, target.at);
        return;
      case 'world':
        this.callbacks.onDropItem(item.id, { clientX: target.clientX, clientY: target.clientY });
        return;
      case 'tab':
      case 'none':
        return;
    }
  }

  /** Says why the item did not go there, beside the place, which shakes. */
  private refuse(anchor: HTMLElement, text: string): void {
    this.clearRefusal();
    this.notice.replaceChildren(element('p', { className: 'hud-tip__warning', text }));
    setHidden(this.notice, false);
    placeBeside(this.notice, anchor, this.notice.parentElement ?? this.root);
    anchor.classList.add('hud-place--shake');
    this.refusal = { anchor, timer: setTimeout(() => this.clearRefusal(), REFUSAL_MS) };
    this.callbacks.onRefused();
  }

  private clearRefusal(): void {
    if (this.refusal === undefined) return;
    clearTimeout(this.refusal.timer);
    this.refusal.anchor.classList.remove('hud-place--shake');
    this.refusal = undefined;
    setHidden(this.notice, true);
  }

  private startTurn(event: PointerEvent): void {
    if (event.button !== 0) return;
    const radians = this.bodyTurn(this.now());
    this.turn.radians = radians;
    this.turning = { pointerId: event.pointerId, x: event.clientX, radians };
    showFist(event.pointerType);
    event.preventDefault();
  }

  private endTurn(): void {
    this.turning = undefined;
    hideFist();
    this.turn.pausedUntilMs = this.now() + SWAY.pauseMs;
    this.turn.swayFromMs = this.turn.pausedUntilMs;
  }
}
