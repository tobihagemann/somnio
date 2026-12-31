import { EQUIP_SLOTS, LEVEL_CAP, ROLES, SOMNIO_PROTOCOL_CONSTANTS } from '@somnio/protocol';
import type { EquipSlot, Role, Spec } from '@somnio/protocol';
import { describe, expect, it } from 'vitest';
import { dayGoods, fillsEmptySlot } from '../src/dayGoods.ts';
import type { Inventory } from '../src/domain/inventory.ts';
import { hashString, seededSequence } from '../src/hash.ts';
import { baseItem, commonInstance } from '../src/items.ts';
import type { BaseItemId, SlotKind } from '../src/items.ts';
import { usableBy } from '../src/loot.ts';
import { specsOf } from '../src/specs.ts';
import { carrying } from './support/items.ts';

const WORN: Record<EquipSlot, BaseItemId> = {
  mainHand: 'sword',
  offHand: 'shield',
  head: 'cap',
  shoulders: 'shoulders',
  chest: 'tunic',
  hands: 'gloves',
  legs: 'trousers',
  feet: 'boots',
  neck: 'amulet',
  bracelet1: 'bracelet',
  bracelet2: 'bracelet',
};
const GEAR = Object.fromEntries(EQUIP_SLOTS.map((slot) => [slot, commonInstance(WORN[slot])])) as Record<EquipSlot, ReturnType<typeof commonInstance>>;

/** The kinds of slot a good can fill for a dreamer on the path, by which slots stand empty. */
function fillableKinds(empty: ReadonlySet<EquipSlot>, spec: Spec | undefined): Set<SlotKind> {
  const kinds = [...empty].map((slot): SlotKind => {
    if (slot === 'bracelet1' || slot === 'bracelet2') return 'bracelet';
    return slot === 'offHand' && spec === 'fighter-blades' ? 'mainHand' : slot;
  });
  return new Set(kinds);
}

describe('the goods of the day', () => {
  it('are two rare, two magic, and two common of six kinds of slot, all for the dreamer, the common ones for empty slots first', () => {
    const random = seededSequence(hashString('goods of the day'));
    const pick = <T>(from: readonly T[]): T => from[Math.floor(random() * from.length)]!;
    const broken: string[] = [];
    let looked = 0;
    let withEmpty = 0;
    for (let sample = 0; sample < 6000; sample += 1) {
      looked += 1;
      const role = pick<Role | undefined>([undefined, ...ROLES]);
      const level = 1 + Math.floor(random() * LEVEL_CAP);
      const spec = role !== undefined && level >= 10 && random() < 0.8 ? pick(specsOf(role)) : undefined;
      const emptyShare = pick([0, 0.4, 0.4, 1]);
      const empty = new Set(EQUIP_SLOTS.filter(() => random() < emptyShare));
      const equipped: Inventory['equipped'] = Object.fromEntries(EQUIP_SLOTS.filter((slot) => !empty.has(slot)).map((slot) => [slot, GEAR[slot]]));
      const day = 20_000 + Math.floor(random() * 2000);
      const carrier = pick(['npc:Shop/mercus', 'npc:Tent/sarcina', 'npc:Camp/viator']);
      const dreamer = { id: `dreamer-${Math.floor(random() * 1e6)}`, level, role, spec };

      const goods = dayGoods(day, carrier, dreamer, equipped);
      const kinds = goods.map(({ baseId }) => baseItem(baseId).slot);
      const tier = level <= 6 ? 1 : level <= 12 ? 2 : 3;
      const wrong = (rule: string): number => broken.push(`${rule}: ${JSON.stringify({ day, carrier, dreamer, empty: [...empty] })}`);
      if (goods.map(({ rarity }) => rarity).join() !== 'rare,rare,uncommon,uncommon,common,common') wrong('rarities');
      if (new Set(kinds).size !== SOMNIO_PROTOCOL_CONSTANTS.maxDayGoods) wrong('kinds of slot');
      if (goods.some(({ baseId }) => !usableBy(baseId, role, spec) || baseId === 'moonstone' || baseId === 'fireworks')) wrong('usable');
      if (goods.some((good) => good.tier !== tier || good.requiredLevel !== level)) wrong('tier and level');
      if (JSON.stringify(dayGoods(day, carrier, dreamer, equipped)) !== JSON.stringify(goods)) wrong('the same again');

      const fillable = fillableKinds(empty, spec);
      // Nothing a trader has serves a Healer's off hand.
      if (role === 'healer') fillable.delete('offHand');
      if (fillable.size === 0) continue;
      withEmpty += 1;
      if (kinds.slice(4).filter((kind) => fillable.has(kind!)).length < Math.min(2, fillable.size)) wrong('empty slots first');
    }
    expect(broken).toEqual([]);
    expect(looked).toBe(6000);
    expect(withEmpty).toBeGreaterThan(4000);
  });

  it('are others on another day, at another trader, for another dreamer, and at another level', () => {
    const goods = (day: number, carrier: string, id: string, level: number) => JSON.stringify(dayGoods(day, carrier, { id, level }, {}));
    const shelves = [
      goods(20_000, 'mercus', 'alice', 3),
      goods(20_001, 'mercus', 'alice', 3),
      goods(20_000, 'sarcina', 'alice', 3),
      goods(20_000, 'mercus', 'bob', 3),
    ];
    expect(new Set(shelves).size).toBe(shelves.length);
    const basesAt = (level: number) => dayGoods(20_000, 'mercus', { id: 'alice', level }, {}).map(({ baseId }) => baseId);
    expect(basesAt(4)).not.toEqual(basesAt(3));
  });
});

describe('fillsEmptySlot', () => {
  const [sword, dagger, shield, bracelet, other] = (['sword', 'dagger', 'shield', 'bracelet', 'bracelet'] as const).map((baseId) => commonInstance(baseId));

  it('counts a bracelet while one wrist is free', () => {
    const filled = [[], [bracelet!], [bracelet!, other!]].map((worn) => fillsEmptySlot('bracelet', carrying({ worn }).equipped, 'fighter', undefined));
    expect(filled).toEqual([true, true, false]);
  });

  it("counts a weapon for a Twinblade's free off hand, and for no other path's", () => {
    const oneSword = carrying({ worn: [sword!] }).equipped;
    expect((['fighter-blades', 'fighter-tank', undefined] as const).map((spec) => fillsEmptySlot('dagger', oneSword, 'fighter', spec))).toEqual([
      true,
      false,
      false,
    ]);
    expect(fillsEmptySlot('mace', carrying({ worn: [sword!, dagger!], spec: 'fighter-blades' }).equipped, 'fighter', 'fighter-blades')).toBe(false);
  });

  it('counts armor and an off hand only for a slot that wears nothing, whatever the tier of the base', () => {
    const armed = carrying({ worn: [sword!, shield!] }).equipped;
    expect([fillsEmptySlot('cap', armed, 'fighter', undefined), fillsEmptySlot('skull-shield', armed, 'fighter', undefined)]).toEqual([true, false]);
    expect(fillsEmptySlot('skull-shield', carrying({ worn: [sword!] }).equipped, 'fighter', undefined)).toBe(true);
  });
});
