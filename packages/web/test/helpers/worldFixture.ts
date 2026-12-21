import { EMPTY_BAR, abilitiesTaught, barMessage, baseItem, isBaseItemId, sectorView } from '@somnio/core';
import type { Point, Sector } from '@somnio/core';
import { EQUIP_SLOTS } from '@somnio/protocol';
import type { Door, EntityMessage, EquipSlot, ItemPiece, Role, SomnioMessage } from '@somnio/protocol';
import type { ClientEntity } from '@/client';

export function clientEntity(overrides: Partial<ClientEntity> = {}): ClientEntity {
  return {
    id: 'self',
    kind: 'player',
    characterModelId: 'hero',
    name: 'Tester',
    radius: 0.3,
    position: { x: 10, z: 10 },
    facing: 0,
    gait: 'jog',
    condition: 'hale',
    level: undefined,
    service: undefined,
    people: undefined,
    outfit: undefined,
    posture: undefined,
    rank: undefined,
    trait: undefined,
    ...overrides,
  };
}

/** An outfit of `pieces`, each at its base's own tier, in `EQUIP_SLOTS` order. */
export function outfit(pieces: Partial<Record<EquipSlot, string>>): ItemPiece[] {
  return EQUIP_SLOTS.flatMap((slot) => {
    const baseId = pieces[slot];
    return baseId === undefined ? [] : [{ slot, baseId, tier: isBaseItemId(baseId) ? baseItem(baseId).tier : 1 }];
  });
}

/**
 * A door on a `door` placement of its own at `at`, opening north: its trigger is the 0.58 m of
 * ground north of `at`. Spread into a sector's overrides.
 */
export function makeDoor(id: string, at: Point, target: Door['target']): Pick<Sector, 'placements' | 'doors'> {
  return {
    placements: [{ id: `${id}-frame`, modelId: 'door', ...at, yaw: 0, elevation: 0 }],
    doors: [{ id, placement: `${id}-frame`, anchor: 'main', target }],
  };
}

/** The first frame of a join: the space, which entity in it is the local player, their people, and the placement revision their reports start from. */
export function enterSpaceFrame(spaceId = 'outdoors', worldSeconds = 0, people = 'vigils', placementRevision = 0): SomnioMessage {
  return { tag: 'enterSpace', payload: { spaceId, selfId: 'self', people, worldSeconds, placementRevision } };
}

/**
 * A `progression` frame of a dreamer of the role, or none, holding each talent named at its rank, at
 * the level with the experience gathered since, the abilities they know on the bar in the book's order.
 */
export function progressionFrame(role: Role | undefined, talents: Readonly<Record<string, number>> = {}, level = 1, experience = 0): SomnioMessage {
  const held = Object.entries(talents).map(([talentId, rank]) => ({ talentId, rank }));
  const bar = [...abilitiesTaught({ talents: held, granted: [] }), ...EMPTY_BAR].slice(0, EMPTY_BAR.length);
  return { tag: 'progression', payload: { level, experience, ...(role === undefined ? {} : { role }), talents: held, bar: barMessage(bar) } };
}

export function sectorFrame(sector: Sector, outdoorDoorIds?: string[]): SomnioMessage {
  return { tag: 'sector', payload: { sector: sectorView(sector), ...(outdoorDoorIds === undefined ? {} : { outdoorDoorIds }) } };
}

/** The local player unless overridden, standing where `clientEntity` does. */
export function entityFrame(overrides: Partial<EntityMessage> = {}): SomnioMessage {
  return {
    tag: 'entity',
    payload: {
      id: 'self',
      kind: 'player',
      characterModelId: 'hero',
      people: 'vigils',
      name: 'Tester',
      radius: 0.3,
      x: 10,
      z: 10,
      facing: 0,
      gait: 'jog',
      condition: 'hale',
      level: 1,
      ...overrides,
    },
  };
}
