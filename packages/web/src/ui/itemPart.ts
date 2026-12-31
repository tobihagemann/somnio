import { EQUIP_SLOTS } from '@somnio/protocol';
import type { EquipSlot } from '@somnio/protocol';
import { chestPlaceAt, chestPlaceNumber, fits, itemCondition } from '@somnio/core';
import type { ChestPlace, Inventory, Item, ItemInstance } from '@somnio/core';
import { t } from '@/i18n';
import { element } from './dom';
import { HUD_ICONS, glyph } from './hudIcons';
import { itemIcon, stackCount } from './itemIcons';
import { comparable, itemTip, wearText } from './itemText';
import type { ItemReader } from './itemText';
import type { Tip } from './hudTooltip';

/** Where an item lies: at a place in the bag, worn in a slot, or in the chest. */
export type ItemSource = { place: number } | { slot: EquipSlot } | { chest: ChestPlace };

/** The source as an item's part carries it in `data-source`, which `sourceOf` reads. */
export function sourceKey(source: ItemSource): string {
  if ('chest' in source) return `chest:${chestPlaceNumber(source.chest)}`;
  return 'place' in source ? `place:${source.place}` : `slot:${source.slot}`;
}

export function sourceOf(node: Element): ItemSource | undefined {
  const [kind, value] = node.getAttribute('data-source')?.split(':') ?? [];
  if (kind === 'place') return { place: Number(value) };
  if (kind === 'chest') return { chest: chestPlaceAt(Number(value)) };
  const slot = EQUIP_SLOTS.find((known) => known === value);
  return kind === 'slot' && slot !== undefined ? { slot } : undefined;
}

/** The anvil on an item that is worn out or nearly so, in red on one that is, and nothing on any other (`wearText`). */
export function wearMark(item: Item): HTMLElement[] {
  if (wearText(item) === undefined) return [];
  return [element('span', { className: `hud-item-wear${itemCondition(item) === 0 ? ' hud-item-wear--gone' : ''}`, children: [glyph(HUD_ICONS.anvil)] })];
}

/**
 * An item where it lies, in the Character window and in the chest: a button with its icon and how many
 * its stack holds, in its slot's frame in its rarity's color. The Character window takes the presses
 * on every such part (`CharacterWindow.takePresses`). `name` is what assistive tech calls it. An
 * `idle` one adds nothing where it is worn, which its frame says in red and its name after that, and so
 * does a worn-out one wherever it lies. One that is worn out or nearly so carries an anvil (`wearMark`).
 *
 * The part `shown` there before is kept where it is the same item's, so a frame arriving between the two
 * clicks of a double click loses no press.
 */
export function itemPart(item: ItemInstance, source: ItemSource, name: string, idle?: string, shown?: Element | null): HTMLButtonElement {
  const wear = wearText(item);
  const gone = itemCondition(item) === 0;
  const says = idle ?? wear;
  const key = sourceKey(source);
  const kept = shown instanceof HTMLButtonElement && shown.dataset.item === item.id && shown.dataset.source === key;
  const part = kept
    ? shown
    : element('button', {
        attributes: { type: 'button', 'data-item': item.id, 'data-source': key, 'aria-haspopup': 'dialog', 'aria-expanded': 'false' },
        children: [itemIcon(item)],
      });
  part.className = `hud-item cursor-open hud-rarity--${item.rarity}${idle === undefined && !gone ? '' : ' hud-item--idle'}${gone ? ' hud-item--worn-out' : ''}`;
  part.setAttribute('aria-label', says === undefined ? name : `${name}. ${says}`);
  part.replaceChildren(part.firstChild!, ...stackCount(item.count), ...wearMark(item));
  return part;
}

/** Puts the part in its place, leaving one that already stands there untouched, since a part taken out and put back loses the keyboard. */
export function stand(place: HTMLElement, part: HTMLElement | undefined): void {
  if (place.firstElementChild !== (part ?? null)) place.replaceChildren(...(part === undefined ? [] : [part]));
}

/**
 * Why an item cannot go somewhere: the ghost's short caption over the place, and the line beside it on
 * letting go. One that is no matter of the item, as a full bag or a fight, is `passing`, and the item's tip says it.
 */
export interface Refusal {
  caption: string;
  notice: string;
  passing?: true;
}

export function bagFull(): Refusal {
  return { caption: t('Bag full'), notice: t('Your bag is full.'), passing: true };
}

/** How a mouse takes an item out of the chest, and why it cannot now. */
export function takingOut(inventory: Inventory, item: Item): { hint: string; refusal: Refusal | undefined } {
  return { hint: t('Right-click or double-click to take it out.'), refusal: fits(inventory, item) ? undefined : bagFull() };
}

/**
 * An item's tip as it shows on its part. On a mouse it also says what a press does (`press`), a piece the
 * reader's role can wear compares with what each slot it compares with holds, whose own tips stand beside
 * it, unless it is `worn` itself, and a set piece shows who drops its pieces while Shift is held, and else says so.
 */
export function partTip(
  item: Item,
  press: { hint: string; refusal: Refusal | undefined } | undefined,
  reader: ItemReader,
  { coarse, worn = false, shift }: { coarse: boolean; worn?: boolean; shift: boolean },
): Tip {
  const refusal = press?.refusal;
  const said = press !== undefined && (refusal === undefined || refusal.passing === true);
  const after = { lines: coarse || !said ? [] : [press.hint], ...(said && refusal !== undefined ? { warning: refusal.notice } : {}) };
  return itemTip(item, after, reader, { compare: !coarse && !worn && comparable(item, reader), sources: shift, shiftHint: !coarse });
}
