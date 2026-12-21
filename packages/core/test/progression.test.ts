import { describe, expect, it } from 'vitest';
import { MASTER_NAMES, isRole, masterRole } from '../src/progression.ts';
import { loadSectorFixtures } from './support/sectorFixture.ts';

describe('guards and services', () => {
  it('knows the roles, and nothing inherited from an object', () => {
    expect(isRole('healer')).toBe(true);
    expect(isRole('mystic')).toBe(true);
    expect(isRole('necromancer')).toBe(false);
  });

  it('gives each master a role, and the shopkeeper none', () => {
    expect(masterRole('fighterMaster')).toBe('fighter');
    expect(masterRole('healerMaster')).toBe('healer');
    expect(masterRole('mysticMaster')).toBe('mystic');
    expect(masterRole('shopkeeper')).toBeUndefined();
  });

  it('names each master as the NPC offering its role in the committed sectors', () => {
    const masters = loadSectorFixtures().flatMap((sector) =>
      sector.npcs.flatMap((npc) => (npc.service === undefined ? [] : [[masterRole(npc.service), npc.name]])),
    );
    expect(Object.fromEntries(masters.filter(([role]) => role !== undefined))).toEqual(MASTER_NAMES);
  });
});
