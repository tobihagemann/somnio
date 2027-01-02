import { describe, expect, it } from 'vitest';
import {
  BOSS_MOVES,
  MONSTER_KINDS,
  bundledModelRegistry,
  droppableBases,
  isBossKindId,
  isMonsterKindId,
  modelForCharacter,
  modelForObjectId,
  monsterKind,
  objectModelStems,
  sectorDropModels,
  sectorModels,
  spawnArea,
  trophyModelStem,
} from '../src/index.ts';
import { loadSectorFixtures } from './support/sectorFixture.ts';

const registry = bundledModelRegistry();
const sectors = loadSectorFixtures();

/** Every string anywhere in `value`. */
function strings(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  return typeof value === 'object' && value !== null ? Object.values(value).flatMap(strings) : [];
}

/**
 * The stems of every model a sector's records name, found by the ids alone, whatever field holds them, so
 * a field added to the sector format or to a boss's moves is looked at here before anyone thinks of it.
 */
function namedStems(value: unknown, seen = new Set<string>()): string[] {
  return strings(value).flatMap((text): string[] => {
    const stems = [modelForObjectId(registry, text)?.stem, modelForCharacter(registry, text)?.stem].filter((stem) => stem !== undefined);
    if (!isMonsterKindId(text) || seen.has(text)) return stems;
    seen.add(text);
    const called = isBossKindId(text) ? namedStems(BOSS_MOVES[text], seen) : [];
    return [...stems, ...namedStems(MONSTER_KINDS[text], seen), ...called];
  });
}

describe('the models a sector shows', () => {
  it.each(sectors.map((sector) => [sector.name, sector] as const))('hold every model the records of %s name', (_name, sector) => {
    const shown = new Set(sectorModels(sector, registry).map(({ stem }) => stem));
    const { placements, things, npcs, monsterSpawns } = sector;
    expect(
      namedStems({ placements, things, npcs: npcs.map(({ characterModelId }) => characterModelId), monsterSpawns }).filter((stem) => !shown.has(stem)),
    ).toEqual([]);
  });

  it("hold what a people's NPC wears and holds, fitted to that people", () => {
    const dressed = sectors.flatMap((sector) =>
      sector.npcs.flatMap((npc) =>
        (npc.outfit ?? []).map((piece) => ({ sector, id: 'wearId' in piece && piece.wearId !== undefined ? piece.wearId : undefined })),
      ),
    );
    const worn = dressed.filter(({ id }) => id !== undefined);
    expect(worn.length).toBeGreaterThan(0);
    for (const { sector, id } of worn) {
      const wear = registry.npcWear.find((row) => row.id === id)!.wear;
      const stems = new Set([wear.default, ...Object.values(wear.peoples ?? {})]);
      expect(sectorModels(sector, registry).some(({ stem }) => stems.has(stem))).toBe(true);
    }
  });

  it('hold every stem the registry gives a placed model, whatever field holds it', () => {
    const missing = registry.objectModels.flatMap((rule) => {
      const stemsOf = (value: unknown): string[] =>
        typeof value !== 'object' || value === null
          ? []
          : Object.entries(value).flatMap(([key, held]) => (key === 'stem' && typeof held === 'string' ? [held] : stemsOf(held)));
      const drawn = objectModelStems(registry, rule.id);
      return stemsOf(rule).filter((stem) => !drawn.includes(stem));
    });
    expect(missing).toEqual([]);
  });

  it('hold what a curtain is drawn to, though no record names it', () => {
    const shown = new Set(sectors.flatMap((sector) => sectorModels(sector, registry).map(({ stem }) => stem)));
    const drawn = registry.objectModels.flatMap(({ drawn }) => (drawn === undefined ? [] : [modelForObjectId(registry, drawn.as)!.stem]));
    expect(drawn).toEqual(['BedCurtain']);
    expect(drawn.filter((stem) => !shown.has(stem))).toEqual([]);
  });

  it('hold every movement the registry names, so each is here before it is played', () => {
    const shown = new Set(sectors.flatMap((sector) => sectorModels(sector, registry).map(({ stem }) => stem)));
    expect(registry.movements.map(({ stem }) => stem).filter((stem) => !shown.has(stem))).toEqual([]);
  });

  it('place a thing in both its models where its placement stands, a nightmare round its spawn, and a rock with what a charge leaves of it', () => {
    const rest = sectors.find(({ name }) => name === 'SunmanesRest')!;
    const places = sectorModels(rest, registry);
    const spawn = rest.monsterSpawns.find(({ kind }) => kind === 'sunmane')!;
    const at = (id: string): unknown[] =>
      places.filter(({ stem }) => stem === (modelForObjectId(registry, id) ?? modelForCharacter(registry, id))!.stem).map((place) => place.at);
    const { whole, cracked, down } = BOSS_MOVES.sunmane.charge.rocks;

    expect(at('sunmane')).toEqual([spawnArea(rest, spawn)]);
    expect(at(whole).length).toBeGreaterThan(0);
    expect([at(cracked), at(down)]).toEqual([at(whole), at(whole)]);

    const land = sectors.find(({ kind, things }) => kind === 'outdoor' && things.some(({ doneModelId }) => doneModelId !== undefined))!;
    const thing = land.things.find(({ doneModelId }) => doneModelId !== undefined)!;
    const placement = land.placements.find(({ id }) => id === thing.placement)!;
    const origin = land.origin!;
    expect(sectorModels(land, registry)).toContainEqual({
      stem: modelForObjectId(registry, thing.doneModelId!)!.stem,
      at: { x: origin.x + placement.x, z: origin.z + placement.z, width: 0, depth: 0 },
    });

    const oasis = sectorModels(
      sectors.find(({ name }) => name === 'Oasis')!,
      registry,
    );
    const standing = (...ids: string[]): Set<string> => {
      const stems = ids.map((id) => modelForObjectId(registry, id)!.stem);
      return new Set(oasis.flatMap((place) => (stems.includes(place.stem) ? [JSON.stringify(place.at)] : [])));
    };
    expect(standing('sluice-ditch-wet', 'sluice-ditch-wet-end'), 'what else a thing changes').toEqual(standing('sluice-ditch'));
  });
});

describe('the models the drops of a sector lie as', () => {
  it('hold the trophy of every kind that spawns there, each base it can drop at its tier, the coins of one that pays any, and a set piece only of a boss', () => {
    for (const sector of sectors) {
      const lying = new Set(sectorDropModels(sector, registry).map(({ stem }) => stem));
      for (const { kind } of sector.monsterSpawns) {
        const trophy = trophyModelStem(registry, kind);
        if (trophy !== undefined) expect(lying).toContain(trophy);
        const { tier } = monsterKind(kind);
        const bases = new Set<string>(droppableBases(tier));
        const rows = registry.wardrobe.filter((row) => bases.has(row.base) && row.tier === tier && row.line === undefined);
        expect(rows.map(({ ground }) => ground).filter((stem) => !lying.has(stem))).toEqual([]);
      }
      const paid = sector.monsterSpawns.some(({ kind }) => monsterKind(kind).bounty > 0);
      expect([sector.name, lying.has(registry.coinModels!.coin), lying.has(registry.coinModels!.pouch)]).toEqual([sector.name, paid, paid]);
      const pieces = registry.wardrobe.filter(({ line }) => line !== undefined).some(({ ground }) => lying.has(ground));
      expect([sector.name, pieces]).toEqual([sector.name, sector.monsterSpawns.some(({ kind }) => isBossKindId(kind))]);
    }
  });
});
