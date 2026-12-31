import { isWardrobeBase } from '@somnio/core';
import type { BaseItemId, ItemDesign, SetTier, Tier, WardrobeBaseId } from '@somnio/core';
import type { Rarity, Role } from '@somnio/protocol';
import { element, picture } from './dom';

/**
 * Each item's icon: a colored picture of its own model on a transparent ground, which the asset
 * pipeline renders into the pack's `UI/Items/`, where `Scripts/bundle-web-assets.sh` names each one.
 * No rarity is drawn in it: the slot it stands in takes the rarity's color. A weapon, a shield, a
 * focus, or an item to use up has one picture for its base, armor and jewelry one for its design at each tier, and a set
 * piece one for its line's design.
 */
export const ITEM_ICONS: Record<Exclude<BaseItemId, WardrobeBaseId>, string> = {
  dagger: '/assets/UI/Items/dagger.png',
  cudgel: '/assets/UI/Items/cudgel.png',
  sword: '/assets/UI/Items/sword.png',
  mace: '/assets/UI/Items/mace.png',
  buckler: '/assets/UI/Items/buckler.png',
  shield: '/assets/UI/Items/shield.png',
  moonstone: '/assets/UI/Items/moonstone.png',
  wand: '/assets/UI/Items/wand.png',
  'bone-dagger': '/assets/UI/Items/bone-dagger.png',
  sabre: '/assets/UI/Items/sabre.png',
  'war-axe': '/assets/UI/Items/war-axe.png',
  'iron-buckler': '/assets/UI/Items/iron-buckler.png',
  'skull-shield': '/assets/UI/Items/skull-shield.png',
  'skull-staff': '/assets/UI/Items/skull-staff.png',
  fireworks: '/assets/UI/Items/fireworks.png',
};

export const WARDROBE_ICONS: Record<WardrobeBaseId, Record<Tier, string>> = {
  cap: {
    1: '/assets/UI/Items/cap.png',
    2: '/assets/UI/Items/cap-t5.png',
    3: '/assets/UI/Items/cap-t3.png',
    4: '/assets/UI/Items/cap-t4.png',
    5: '/assets/UI/Items/cap-t2.png',
  },
  shoulders: {
    1: '/assets/UI/Items/shoulders.png',
    2: '/assets/UI/Items/shoulders-t5.png',
    3: '/assets/UI/Items/shoulders-t3.png',
    4: '/assets/UI/Items/shoulders-t4.png',
    5: '/assets/UI/Items/shoulders-t2.png',
  },
  tunic: {
    1: '/assets/UI/Items/tunic.png',
    2: '/assets/UI/Items/tunic-t5.png',
    3: '/assets/UI/Items/tunic-t3.png',
    4: '/assets/UI/Items/tunic-t4.png',
    5: '/assets/UI/Items/tunic-t2.png',
  },
  gloves: {
    1: '/assets/UI/Items/gloves.png',
    2: '/assets/UI/Items/gloves-t5.png',
    3: '/assets/UI/Items/gloves-t3.png',
    4: '/assets/UI/Items/gloves-t4.png',
    5: '/assets/UI/Items/gloves-t2.png',
  },
  trousers: {
    1: '/assets/UI/Items/trousers.png',
    2: '/assets/UI/Items/trousers-t5.png',
    3: '/assets/UI/Items/trousers-t3.png',
    4: '/assets/UI/Items/trousers-t4.png',
    5: '/assets/UI/Items/trousers-t2.png',
  },
  boots: {
    1: '/assets/UI/Items/boots.png',
    2: '/assets/UI/Items/boots-t5.png',
    3: '/assets/UI/Items/boots-t3.png',
    4: '/assets/UI/Items/boots-t4.png',
    5: '/assets/UI/Items/boots-t2.png',
  },
  amulet: {
    1: '/assets/UI/Items/amulet.png',
    2: '/assets/UI/Items/amulet-t5.png',
    3: '/assets/UI/Items/amulet-t3.png',
    4: '/assets/UI/Items/amulet-t4.png',
    5: '/assets/UI/Items/amulet-t2.png',
  },
  bracelet: {
    1: '/assets/UI/Items/bracelet.png',
    2: '/assets/UI/Items/bracelet-t5.png',
    3: '/assets/UI/Items/bracelet-t3.png',
    4: '/assets/UI/Items/bracelet-t4.png',
    5: '/assets/UI/Items/bracelet-t2.png',
  },
};

/** A set piece's icon, its line's design, by base and role at each tier its designs exist at (`SET_TIERS`). */
export const WARDROBE_LINE_ICONS: Record<WardrobeBaseId, Record<Role, Record<SetTier, string>>> = {
  cap: {
    fighter: { 1: '/assets/UI/Items/cap-fighter-t1.png', 2: '/assets/UI/Items/cap-fighter-t5.png', 3: '/assets/UI/Items/cap-fighter-t3.png' },
    healer: { 1: '/assets/UI/Items/cap-healer-t1.png', 2: '/assets/UI/Items/cap-healer-t5.png', 3: '/assets/UI/Items/cap-healer-t3.png' },
    mystic: { 1: '/assets/UI/Items/cap-mystic-t1.png', 2: '/assets/UI/Items/cap-mystic-t5.png', 3: '/assets/UI/Items/cap-mystic-t3.png' },
  },
  shoulders: {
    fighter: { 1: '/assets/UI/Items/shoulders-fighter-t1.png', 2: '/assets/UI/Items/shoulders-fighter-t5.png', 3: '/assets/UI/Items/shoulders-fighter-t3.png' },
    healer: { 1: '/assets/UI/Items/shoulders-healer-t1.png', 2: '/assets/UI/Items/shoulders-healer-t5.png', 3: '/assets/UI/Items/shoulders-healer-t3.png' },
    mystic: { 1: '/assets/UI/Items/shoulders-mystic-t1.png', 2: '/assets/UI/Items/shoulders-mystic-t5.png', 3: '/assets/UI/Items/shoulders-mystic-t3.png' },
  },
  tunic: {
    fighter: { 1: '/assets/UI/Items/tunic-fighter-t1.png', 2: '/assets/UI/Items/tunic-fighter-t5.png', 3: '/assets/UI/Items/tunic-fighter-t3.png' },
    healer: { 1: '/assets/UI/Items/tunic-healer-t1.png', 2: '/assets/UI/Items/tunic-healer-t5.png', 3: '/assets/UI/Items/tunic-healer-t3.png' },
    mystic: { 1: '/assets/UI/Items/tunic-mystic-t1.png', 2: '/assets/UI/Items/tunic-mystic-t5.png', 3: '/assets/UI/Items/tunic-mystic-t3.png' },
  },
  gloves: {
    fighter: { 1: '/assets/UI/Items/gloves-fighter-t1.png', 2: '/assets/UI/Items/gloves-fighter-t5.png', 3: '/assets/UI/Items/gloves-fighter-t3.png' },
    healer: { 1: '/assets/UI/Items/gloves-healer-t1.png', 2: '/assets/UI/Items/gloves-healer-t5.png', 3: '/assets/UI/Items/gloves-healer-t3.png' },
    mystic: { 1: '/assets/UI/Items/gloves-mystic-t1.png', 2: '/assets/UI/Items/gloves-mystic-t5.png', 3: '/assets/UI/Items/gloves-mystic-t3.png' },
  },
  trousers: {
    fighter: { 1: '/assets/UI/Items/trousers-fighter-t1.png', 2: '/assets/UI/Items/trousers-fighter-t5.png', 3: '/assets/UI/Items/trousers-fighter-t3.png' },
    healer: { 1: '/assets/UI/Items/trousers-healer-t1.png', 2: '/assets/UI/Items/trousers-healer-t5.png', 3: '/assets/UI/Items/trousers-healer-t3.png' },
    mystic: { 1: '/assets/UI/Items/trousers-mystic-t1.png', 2: '/assets/UI/Items/trousers-mystic-t5.png', 3: '/assets/UI/Items/trousers-mystic-t3.png' },
  },
  boots: {
    fighter: { 1: '/assets/UI/Items/boots-fighter-t1.png', 2: '/assets/UI/Items/boots-fighter-t5.png', 3: '/assets/UI/Items/boots-fighter-t3.png' },
    healer: { 1: '/assets/UI/Items/boots-healer-t1.png', 2: '/assets/UI/Items/boots-healer-t5.png', 3: '/assets/UI/Items/boots-healer-t3.png' },
    mystic: { 1: '/assets/UI/Items/boots-mystic-t1.png', 2: '/assets/UI/Items/boots-mystic-t5.png', 3: '/assets/UI/Items/boots-mystic-t3.png' },
  },
  amulet: {
    fighter: { 1: '/assets/UI/Items/amulet-fighter-t1.png', 2: '/assets/UI/Items/amulet-fighter-t5.png', 3: '/assets/UI/Items/amulet-fighter-t3.png' },
    healer: { 1: '/assets/UI/Items/amulet-healer-t1.png', 2: '/assets/UI/Items/amulet-healer-t5.png', 3: '/assets/UI/Items/amulet-healer-t3.png' },
    mystic: { 1: '/assets/UI/Items/amulet-mystic-t1.png', 2: '/assets/UI/Items/amulet-mystic-t5.png', 3: '/assets/UI/Items/amulet-mystic-t3.png' },
  },
  bracelet: {
    fighter: { 1: '/assets/UI/Items/bracelet-fighter-t1.png', 2: '/assets/UI/Items/bracelet-fighter-t5.png', 3: '/assets/UI/Items/bracelet-fighter-t3.png' },
    healer: { 1: '/assets/UI/Items/bracelet-healer-t1.png', 2: '/assets/UI/Items/bracelet-healer-t5.png', 3: '/assets/UI/Items/bracelet-healer-t3.png' },
    mystic: { 1: '/assets/UI/Items/bracelet-mystic-t1.png', 2: '/assets/UI/Items/bracelet-mystic-t5.png', 3: '/assets/UI/Items/bracelet-mystic-t3.png' },
  },
};

export function itemIcon(design: ItemDesign): HTMLImageElement {
  return picture(itemIconSource(design), 'hud-item-icon');
}

/** How many a stack holds, over its picture's corner, nothing for a single item. */
export function stackCount(count = 1): HTMLElement[] {
  return count === 1 ? [] : [element('span', { className: 'hud-item-count', text: String(count), attributes: { 'aria-hidden': 'true' } })];
}

/** An item's icon in a slot of its own, with how many its stack holds, the slot's frame in its rarity's color. */
export function itemSlot(item: ItemDesign & { rarity: Rarity; count?: number }): HTMLElement {
  return element('span', { className: `hud-item-slot hud-rarity--${item.rarity}`, children: [itemIcon(item), ...stackCount(item.count)] });
}

function itemIconSource(design: ItemDesign): string {
  if (design.line !== undefined) return WARDROBE_LINE_ICONS[design.baseId][design.line][design.tier];
  return isWardrobeBase(design.baseId) ? WARDROBE_ICONS[design.baseId][design.tier] : ITEM_ICONS[design.baseId];
}
