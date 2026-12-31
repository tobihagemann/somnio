import { describe, expect, it } from 'vitest';
import { cursorFor } from '@/ui/cursors';

describe('cursorFor', () => {
  it.each([
    ['a nightmare', { kind: 'entity', entityId: 'monster:1' }, 'monster', 'attack'],
    ['an NPC', { kind: 'entity', entityId: 'npc:Meadow/verna' }, 'npc', 'talk'],
    ['another dreamer', { kind: 'entity', entityId: 'bren' }, 'peer', 'point'],
    ['a Shade', { kind: 'entity', entityId: 'summon:1' }, 'summon', 'point'],
    ['the bounty board', { kind: 'fixture', carrierId: 'fixture:Meadow/fixture-1' }, undefined, 'notice', 'bountyBoard'],
    ['the chest', { kind: 'fixture', carrierId: 'fixture:Hall/fixture-1' }, undefined, 'chest', 'chest'],
    ['a sight, which only says something,', { kind: 'sight', sightId: 'sight:Meadow/stone' }, undefined, 'point'],
    ['a door', { kind: 'door', sector: 'Meadow', doorId: 'to-hall' }, undefined, 'door'],
    ['a seat', { kind: 'seat', seat: { sector: 'Meadow', placementId: 'chair-1', place: 0 } }, undefined, 'stool'],
    ['a thing to handle', { kind: 'thing', thingId: 'thing:Meadow/bell-1' }, undefined, 'open'],
    ['a drop', { kind: 'loot', lootId: 'near' }, undefined, 'open'],
    ['the ground', { kind: 'ground', point: { x: 1, z: 2 } }, undefined, 'point'],
    ['nothing', undefined, undefined, 'point'],
  ] as const)('says what a press on %s does', (_what, target, entityKind, cursor, service?: 'bountyBoard' | 'chest') => {
    expect(cursorFor(target, entityKind, service)).toBe(cursor);
  });
});
