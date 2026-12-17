import { chmodSync, mkdtempSync, rmSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import registryJSON from '@somnio/core/data/ModelRegistry.json' with { type: 'json' };
import { ModelRegistryError, OUTDOOR_SPACE_ID, SOMNIO_CONSTANTS, WorldError } from '@somnio/core';
import { STARTER_SECTOR } from '@somnio/data';
import { SECTOR_FIXTURE_NAMES } from '../../core/test/support/sectorFixture.ts';
import { TEST_REGISTRY, interiorSector } from '../../core/test/support/worldFixture.ts';
import { DEV_SECTORS_DIRECTORY } from '../src/config.ts';
import { SectorCacheError, loadSectorCache, loadWorld, requireSectorsLoaded, ruleSectorIssues } from '../src/sectors/sectorCache.ts';
import { makeNPC, makeSector, makeWorld } from './support/sectorFactory.ts';

const CORRUPT_DIRECTORY = resolve(dirname(fileURLToPath(import.meta.url)), 'fixtures/corrupt');

function errorKind(run: () => unknown): { kind: string; path: string } | undefined {
  try {
    run();
    return undefined;
  } catch (error) {
    if (error instanceof SectorCacheError) return { kind: error.kind, path: error.path };
    throw error;
  }
}

describe('loadSectorCache', () => {
  it('reads every shipped sector and keys by bare filename', () => {
    const sectors = loadSectorCache(DEV_SECTORS_DIRECTORY);
    expect([...sectors.keys()]).toEqual([...SECTOR_FIXTURE_NAMES]);
    const library = sectors.get('EdariaLibrary');
    expect(library?.name).toBe('EdariaLibrary');
    expect(library?.kind).toBe('interior');
  });

  it('returns one entry per loaded sector', () => {
    const sectors = loadSectorCache(DEV_SECTORS_DIRECTORY);
    expect(sectors.size).toBe(38);
    expect(sectors.get('EdariaArena')?.monsterSpawns.length).toBe(1);
  });

  it('unknown sector lookup returns undefined', () => {
    expect(loadSectorCache(DEV_SECTORS_DIRECTORY).get('DoesNotExist')).toBeUndefined();
  });

  it('parse failure surfaces SectorCacheError parseFailed with the file path', () => {
    const failure = errorKind(() => loadSectorCache(CORRUPT_DIRECTORY));
    expect(failure?.kind).toBe('parseFailed');
    expect(failure?.path.endsWith('Truncated.somnio-sector')).toBe(true);
  });

  it('unreadable directory surfaces SectorCacheError unreadable', () => {
    const bogus = `/var/empty/does-not-exist-${crypto.randomUUID()}`;
    expect(errorKind(() => loadSectorCache(bogus))).toEqual({ kind: 'unreadable', path: bogus });
  });

  /** Unreadable as well, so a loader that reads before its size check, or swallows the check, reports `unreadable`. */
  it('a file over the byte cap surfaces SectorCacheError tooLarge without being read', () => {
    const directory = mkdtempSync(join(tmpdir(), 'sector-cache-'));
    const path = join(directory, 'Huge.somnio-sector');
    try {
      writeFileSync(path, '');
      truncateSync(path, SOMNIO_CONSTANTS.maxSectorFileBytes + 1);
      chmodSync(path, 0o000);
      expect(errorKind(() => loadSectorCache(directory))).toEqual({ kind: 'tooLarge', path });
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  /** A device reports size 0, so only refusing what is not a regular file keeps `/dev/zero` or a FIFO from being read without end. */
  it('a sector path that is not a regular file surfaces SectorCacheError unreadable', () => {
    const directory = mkdtempSync(join(tmpdir(), 'sector-cache-'));
    const path = join(directory, 'Device.somnio-sector');
    try {
      symlinkSync('/dev/null', path);
      expect(errorKind(() => loadSectorCache(directory))).toEqual({ kind: 'unreadable', path });
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it('a directory without somnio-sector files loads an empty map', () => {
    const directory = mkdtempSync(join(tmpdir(), 'sector-cache-'));
    try {
      // A stale extension-less file must be skipped, not loaded.
      writeFileSync(join(directory, 'EdariaSquare'), Buffer.from([0]));
      expect(loadSectorCache(directory).size).toBe(0);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it('requireSectorsLoaded throws on empty and returns on non-empty', () => {
    expect(errorKind(() => requireSectorsLoaded(new Map(), '/x'))?.kind).toBe('noSectorsLoaded');
    expect(() => requireSectorsLoaded(loadSectorCache(DEV_SECTORS_DIRECTORY), '/x')).not.toThrow();
  });
});

describe('loadWorld', () => {
  const starter = interiorSector(STARTER_SECTOR, { spawn: { x: 5, z: 5, facing: 90 } });
  const sectorsOf = (...sectors: ReturnType<typeof makeSector>[]) => new Map(sectors.map((sector) => [sector.name, sector]));

  it('loads the shipped sectors over the shipped registry with nothing to report', () => {
    const world = loadWorld(loadSectorCache(DEV_SECTORS_DIRECTORY), registryJSON);
    expect(world.issues).toEqual([]);
    expect([...world.spaces.keys()]).toEqual([
      OUTDOOR_SPACE_ID,
      'Bridgewrights',
      'CombDrying',
      'EdariaArena',
      'EdariaFighterHall',
      'EdariaHealerHall',
      'EdariaInn',
      'EdariaLibrary',
      'EdariaMysticTower',
      'EdariaShop',
      'GraveyardBurialChamber',
      'GraveyardCrypt',
      'HiveCombs',
      'HoneyLoft',
      'HornWatch',
      'NetMenders',
      'PomariasPress',
      'QueensCell',
      'ReedCradle',
      'RushWeavers',
      'SmokeKitchen',
      'TwoBridges',
    ]);
    expect(world.starterSpawn).toMatchObject({ space: STARTER_SECTOR });
  });

  it('names what the rules rely on and the sectors lack, and nothing in the shipped world', () => {
    expect(ruleSectorIssues(loadSectorCache(DEV_SECTORS_DIRECTORY))).toEqual([]);
    expect(ruleSectorIssues(sectorsOf(starter, interiorSector('EdariaInn')))).toEqual([
      'sector EdariaInn has no spawn to wake at',
      'the fighter-trial quest names carrier npc:EdariaFighterHall/pugnax, which is not loaded',
      'the healer-trial quest names carrier npc:EdariaHealerHall/sana, which is not loaded',
      'the healer-trial quest names sector BeeFields, which is not loaded',
      'the mystic-trial quest names carrier npc:EdariaMysticTower/tacita, which is not loaded',
      'the mystic-trial quest names sector BlossomMeadow, which is not loaded',
      'the mystic-trial quest names sector BeeFields, which is not loaded',
      'the mystic-trial quest names sector BlossomWood, which is not loaded',
      'the follow-through-task quest names carrier npc:EdariaFighterHall/pugnax, which is not loaded',
      'the drawing-back-task quest names carrier npc:EdariaHealerHall/sana, which is not loaded',
      'the newcomer-errand quest names carrier npc:EdariaLibrary/libus, which is not loaded',
      'the newcomer-errand quest names carrier npc:EdariaShop/mercus, which is not loaded',
      'the newcomer-errand quest names carrier fixture:EdariaSquare/fixture-1, which is not loaded',
      'the newcomer-errand quest names carrier npc:EdariaFighterHall/pugnax, which is not loaded',
      'the newcomer-errand quest names carrier npc:EdariaHealerHall/sana, which is not loaded',
      'the newcomer-errand quest names sector EdariaSquare, which is not loaded',
      'the east-of-the-gate quest names carrier npc:EdariaLibrary/libus, which is not loaded',
      'the east-of-the-gate quest names carrier npc:BlossomMeadow/verna, which is not loaded',
      'the word-for-memor-fighter quest names carrier npc:EdariaFighterHall/pugnax, which is not loaded',
      'the word-for-memor-fighter quest names carrier npc:BlossomMeadow/verna, which is not loaded',
      'the word-for-memor-healer quest names carrier npc:EdariaHealerHall/sana, which is not loaded',
      'the word-for-memor-healer quest names carrier npc:BlossomMeadow/verna, which is not loaded',
      'the word-for-memor-mystic quest names carrier npc:EdariaMysticTower/tacita, which is not loaded',
      'the word-for-memor-mystic quest names carrier npc:BlossomMeadow/verna, which is not loaded',
      'the the-first-green quest names carrier npc:BlossomMeadow/verna, which is not loaded',
      'the the-first-green quest names sector BlossomMeadow, which is not loaded',
      'the a-word-to-the-orchards quest names carrier npc:BlossomMeadow/verna, which is not loaded',
      'the a-word-to-the-orchards quest names carrier npc:Orchards/pomaria, which is not loaded',
      'the the-swollen-comb quest names carrier npc:Orchards/pomaria, which is not loaded',
      'the the-swollen-comb quest names sector BeeFields, which is not loaded',
      'the the-queen-in-the-comb quest names carrier npc:Hive/lentus, which is not loaded',
      'the what-the-thaw-carries quest names carrier npc:Orchards/pomaria, which is not loaded',
      'the what-the-thaw-carries quest names carrier npc:ThawRivers/rivus, which is not loaded',
      'the what-the-thaw-carries quest names sector ThawRivers, which is not loaded',
      'the the-strangled-town quest names carrier npc:OvergrownRuin/vetus, which is not loaded',
      'the the-strangled-town quest names sector OvergrownRuin, which is not loaded',
      'the the-strangled-town quest names sector OvergrownRuin, which is not loaded',
      'the into-the-bloom quest names carrier npc:Jungle/semita, which is not loaded',
      'the soothing-ver quest names carrier npc:VersHeart/custos, which is not loaded',
      'the half-remembered quest names carrier npc:Orchards/pomaria, which is not loaded',
      'the half-remembered quest names sector BlossomMeadow, which is not loaded',
      'the half-remembered quest names sector OvergrownRuin, which is not loaded',
      'the half-remembered quest names sector ThawRivers, which is not loaded',
      'the hares-on-the-road quest names carrier npc:BlossomMeadow/verna, which is not loaded',
      'the the-mantis-in-the-clover quest names carrier npc:BeeFields/mellita, which is not loaded',
      'the the-mantis-in-the-clover quest names sector BeeFields, which is not loaded',
      'the what-walks-at-night quest names carrier npc:BlossomWood/lupinus, which is not loaded',
      'the what-walks-at-night quest names sector BlossomWood, which is not loaded',
      'the the-stag-in-bloom quest names carrier npc:BlossomWood/lupinus, which is not loaded',
      'the the-stag-in-bloom quest names sector BlossomWood, which is not loaded',
      'the comb-by-comb quest names carrier npc:Hive/lentus, which is not loaded',
      'the comb-by-comb quest names sector HiveCombs, which is not loaded',
      'the crows-in-the-rows quest names carrier npc:Orchards/pomaria, which is not loaded',
      'the crows-in-the-rows quest names sector Orchards, which is not loaded',
      'the toads-at-the-ford quest names carrier npc:ThawRivers/rivus, which is not loaded',
      'the toads-at-the-ford quest names sector ThawRivers, which is not loaded',
      'the woken-too-early quest names carrier npc:TrollVillage/lucilla, which is not loaded',
      'the woken-too-early quest names sector TrollVillage, which is not loaded',
      'the tusks-for-the-bridge quest names carrier npc:TrollVillage/lucilla, which is not loaded',
      'the moths-at-the-lamps quest names carrier npc:OvergrownRuin/vetus, which is not loaded',
      'the moths-at-the-lamps quest names sector OvergrownRuin, which is not loaded',
      'the strangled-paths quest names carrier npc:Jungle/semita, which is not loaded',
      'the strangled-paths quest names sector Jungle, which is not loaded',
      'the restless-graves quest names carrier npc:Graveyard/memor, which is not loaded',
      'the restless-graves quest names sector Graveyard, which is not loaded',
      'the cracked-skulls quest names carrier npc:Graveyard/memor, which is not loaded',
      'the into-the-crypt quest names carrier npc:Graveyard/memor, which is not loaded',
    ]);
    const land = { size: { width: 40.96, depth: 40.96 } };
    const inn = interiorSector('EdariaInn', { spawn: { x: 5, z: 5, facing: 0 } });
    const lands = (
      [
        ['BlossomMeadow', 'verna'],
        ['BeeFields', 'mellita'],
        ['BlossomWood', 'lupinus'],
        ['Hive', 'lentus'],
        ['Orchards', 'pomaria'],
        ['ThawRivers', 'rivus'],
        ['TrollVillage', 'lucilla'],
        ['OvergrownRuin', 'vetus'],
        ['Jungle', 'semita'],
        ['VersHeart', 'custos'],
      ] as const
    ).map(([name, keeper]) => makeSector(name, { ...land, npcs: [makeNPC(keeper, { x: 5, z: 5 }, {})] }));
    const combs = interiorSector('HiveCombs');
    const halls = (
      [
        ['EdariaFighterHall', 'pugnax'],
        ['EdariaHealerHall', 'sana'],
        ['EdariaMysticTower', 'tacita'],
        ['EdariaLibrary', 'libus'],
        ['EdariaShop', 'mercus'],
      ] as const
    ).map(([name, carrier]) => interiorSector(name, { npcs: [makeNPC(carrier, { x: 5, z: 5 }, {})] }));
    const graveyard = makeSector('Graveyard', { ...land, npcs: [makeNPC('memor', { x: 5, z: 5 }, {})] });
    const board = { id: 'notice-board-1', modelId: 'notice-board', x: 5, z: 5, yaw: 0, elevation: 0 };
    const square = makeSector('EdariaSquare', {
      size: { width: 40.96, depth: 40.96 },
      placements: [board],
      fixtures: [{ id: 'fixture-1', placement: board.id, service: 'bountyBoard' }],
    });
    expect(ruleSectorIssues(sectorsOf(starter, inn, ...lands, combs, ...halls, graveyard, square))).toEqual([]);
    expect(
      ruleSectorIssues(
        sectorsOf(starter, inn, ...lands, combs, ...halls, graveyard, square, makeSector('BlossomWood', { npcs: [makeNPC('lupinus', { x: 5, z: 5 }, {})] })),
      ),
    ).toEqual(['the mystic-trial quest names a place at (35.5, 18) outside sector BlossomWood']);
  });

  it('names a quest that a quest needs, alone or among several, and that does not exist', async () => {
    vi.resetModules();
    vi.doMock('../../core/data/quests.json', async (importOriginal) => {
      const committed = (await importOriginal<{ default: Record<string, object> }>()).default;
      const asked = {
        giver: 'npc:EdariaShop/mercus',
        turnIn: 'npc:EdariaShop/mercus',
        objectives: [{ kind: 'driveOff', count: 1, labelKey: 'Drive off a nightmare.' }],
      };
      return {
        default: {
          ...committed,
          'needs-one': { ...asked, labelKey: 'One', needs: { quest: 'lost-quest' } },
          'needs-several': { ...asked, labelKey: 'Several', needs: { quests: ['restless-graves', 'missing-quest'] } },
        },
      };
    });
    try {
      const fresh = await import('../src/sectors/sectorCache.ts');
      expect(fresh.ruleSectorIssues(fresh.loadSectorCache(DEV_SECTORS_DIRECTORY))).toEqual([
        'the needs-one quest needs quest lost-quest, which does not exist',
        'the needs-several quest needs quest missing-quest, which does not exist',
      ]);
    } finally {
      vi.doUnmock('../../core/data/quests.json');
      vi.resetModules();
    }
  });

  it('carries the starter spawn in the coordinates of its space', () => {
    expect(loadWorld(sectorsOf(starter), TEST_REGISTRY).starterSpawn).toEqual({ space: STARTER_SECTOR, position: { x: 5, z: 5 }, facing: 90 });
  });

  /** Falling back to an empty registry would serve a world with no collision and every door inert. */
  it('fails on a registry that does not parse', () => {
    expect(() => loadWorld(sectorsOf(starter), { objectModels: 'none' })).toThrow(ModelRegistryError);
  });

  it.each([
    ['is missing', []],
    ['has no spawn', [interiorSector(STARTER_SECTOR)]],
  ])('fails when the starter sector %s', (_label, sectors) => {
    expect(() => loadWorld(sectorsOf(makeSector('Field'), ...sectors), TEST_REGISTRY)).toThrow(WorldError);
  });

  it('fails on a world the core refuses, such as overlapping outdoor sectors', () => {
    expect(() => makeWorld([makeSector('Field'), makeSector('Meadow')])).toThrow(/overlap/);
  });
});
