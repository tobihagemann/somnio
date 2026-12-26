import { SOMNIO_PROTOCOL_CONSTANTS, decodeSomnioMessage, encodeSomnioMessage } from '@somnio/protocol';
import { describe, expect, it, vi } from 'vitest';
import {
  BOUNTY_KINDS,
  boardDay,
  boardTurnsAt,
  bountyIdOf,
  bountyLands,
  bountyOf,
  bountiesOfferedAt,
  bountyQuest,
  bountyKeeper,
  bountyTurnedInAt,
  chosenBounties,
  dayBounties,
  isBountyId,
  isBountyKindId,
  storedBounty,
} from '../src/bounties.ts';
import type { Bounty, BountyLand } from '../src/bounties.ts';
import { bountyExperience } from '../src/levels.ts';
import { coreCatalog, lookupIn } from '../src/catalog.ts';
import { NO_PROGRESSION } from '../src/progression.ts';
import { MONSTER_KIND_IDS, bossMoves, isBroodKindId, isSummonedKindId, monsterKind } from '../src/monsterKinds.ts';
import {
  NO_QUESTS,
  QUEST_IDS,
  advancedQuests,
  bountiesLeft,
  bountyReplacedBy,
  collectsTrophy,
  drivesOff,
  markerFor,
  mayTakeBounty,
  quest,
  questComplete,
  questsMessage,
  questsOf,
  shareOutcomeFor,
  turnInFor,
  withAcceptedBounty,
  withBoardDay,
  withBountyLands,
  withTurnedIn,
  withoutQuest,
} from '../src/quests.ts';
import type { QuestCarrier, QuestLog } from '../src/quests.ts';
import type * as Lands from '../src/lands.ts';
import { NOBODY } from './support/questReader.ts';
import { loadSectorFixtures } from './support/sectorFixture.ts';
import { interiorSector, outdoorSector } from './support/worldFixture.ts';

/** Three lands of the year with keepers of their own, one who gives quests too, standing in for the committed land table's keepers. */
const KEEPERS: Record<string, string> = { Barrow: 'npc:Barrow/keeper', Fen: 'npc:Fen/keeper', Meadow: 'npc:BlossomMeadow/verna' };

vi.mock('../src/lands.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof Lands>()),
  keeperOf: (sector: string) => KEEPERS[sector],
}));

const DAY = boardDay(Date.UTC(2026, 10, 16));

const GRAVEYARD: Bounty = { day: DAY, land: 'Graveyard', monsterKind: 'skeleton-warrior', objective: 'collect', count: 4, reward: { coins: 120, gear: 3 } };
const ARENA: Bounty = { day: DAY, land: 'EdariaArena', monsterKind: 'ghost', objective: 'driveOff', count: 6, reward: { coins: 72 } };

const GRAVEYARD_CRYPT: Bounty = { ...GRAVEYARD, land: 'GraveyardCrypt', monsterKind: 'skeleton-minion' };

const board = { id: 'fixture:EdariaSquare/fixture-1', service: 'bountyBoard' } as const;

/** Whether one nightmare driven off, or one trophy picked up, would advance both bounties. */
function clash(a: Bounty, b: Bounty): boolean {
  return a.monsterKind === b.monsterKind && (a.objective === 'collect' || b.objective === 'collect' || a.land === b.land);
}

/** A log holding `count` committed quests and no bounty. */
function committed(count: number): QuestLog {
  return { active: Array.from({ length: count }, () => ({ questId: 'into-the-crypt' as const, progress: [0] })), done: [], bounties: [] };
}

function ghostLand(name: string): BountyLand {
  return { name, kinds: [{ kind: 'ghost', alive: 3 }], wayLevel: 0 };
}

/** Eight lands, two with keepers, more than a day chooses for a dreamer. */
const LANDS = ['Barrow', 'Fen', ...Array.from({ length: 6 }, (_, index) => `Land${index}`)].map(ghostLand);
const DAYS = Array.from({ length: 200 }, (_, index) => DAY + index);

describe("the board's day", () => {
  it('is the UTC day, and turns at the next 00:00 UTC', () => {
    expect([boardDay(Date.UTC(2026, 10, 16, 23, 59, 59, 999)), boardDay(Date.UTC(2026, 10, 17))]).toEqual([DAY, DAY + 1]);
    expect(boardTurnsAt(DAY)).toBe(Date.UTC(2026, 10, 17));
  });
});

describe('the lands', () => {
  it('are the committed sectors keeping nightmares alive, outdoors and in, but not the boss chamber, with how many of each kind they keep', () => {
    expect(bountyLands(loadSectorFixtures()).map(({ name, kinds }) => ({ name, kinds }))).toEqual([
      { name: 'AestasHeart', kinds: [{ kind: 'surf-stallion', alive: 4 }] },
      {
        name: 'AutumnWood',
        kinds: [
          { kind: 'boar', alive: 3 },
          { kind: 'bogey', alive: 1 },
          { kind: 'wolf', alive: 4 },
        ],
      },
      {
        name: 'BeeFields',
        kinds: [
          { kind: 'bloom-mantis', alive: 4 },
          { kind: 'field-bee', alive: 14 },
        ],
      },
      {
        name: 'BlossomMeadow',
        kinds: [
          { kind: 'meadow-hare', alive: 5 },
          { kind: 'petal-wisp', alive: 9 },
        ],
      },
      {
        name: 'BlossomWood',
        kinds: [
          { kind: 'blossom-stag', alive: 1, rare: true },
          { kind: 'nettle-sprite', alive: 9 },
        ],
      },
      {
        name: 'Desert',
        kinds: [
          { kind: 'dust-devil', alive: 6 },
          { kind: 'horned-viper', alive: 5 },
        ],
      },
      { name: 'DrownedNave', kinds: [{ kind: 'drowned-cantor', alive: 6 }] },
      {
        name: 'EarlySummer',
        kinds: [
          { kind: 'briar-fox', alive: 6 },
          { kind: 'swarm-scout', alive: 6 },
        ],
      },
      { name: 'EdariaArena', kinds: [{ kind: 'ghost', alive: 3 }] },
      { name: 'GnawedHall', kinds: [{ kind: 'pride-guard', alive: 8 }] },
      {
        name: 'Graveyard',
        kinds: [
          { kind: 'skeleton-minion', alive: 4 },
          { kind: 'skeleton-warrior', alive: 2 },
        ],
      },
      {
        name: 'GraveyardCrypt',
        kinds: [
          { kind: 'skeleton-minion', alive: 3 },
          { kind: 'skeleton-warrior', alive: 2 },
        ],
      },
      {
        name: 'Hive',
        kinds: [
          { kind: 'hive-guard', alive: 11 },
          { kind: 'wax-golem', alive: 3 },
        ],
      },
      { name: 'HiveCombs', kinds: [{ kind: 'comb-drone', alive: 12 }] },
      {
        name: 'Jungle',
        kinds: [
          { kind: 'plume-warden', alive: 8 },
          { kind: 'strangler-vine', alive: 3 },
        ],
      },
      { name: 'LionDen', kinds: [{ kind: 'den-lioness', alive: 8 }] },
      { name: 'NorthMeadow', kinds: [{ kind: 'ghost', alive: 3 }] },
      {
        name: 'NorthWood',
        kinds: [
          { kind: 'bogey', alive: 1 },
          { kind: 'wolf', alive: 4 },
        ],
      },
      { name: 'Oasis', kinds: [{ kind: 'reed-crocodile', alive: 3 }] },
      { name: 'Orchards', kinds: [{ kind: 'orchard-crow', alive: 6 }] },
      {
        name: 'OvergrownRuin',
        kinds: [
          { kind: 'bud-shaman', alive: 3 },
          { kind: 'thorn-warden', alive: 8 },
        ],
      },
      {
        name: 'PirateShore',
        kinds: [
          { kind: 'reef-crab', alive: 4 },
          { kind: 'wrecker', alive: 6 },
        ],
      },
      {
        name: 'PoppyMeadow',
        kinds: [
          { kind: 'poppy-sleeper', alive: 5 },
          { kind: 'scythe-cricket', alive: 9 },
        ],
      },
      {
        name: 'Savanna',
        kinds: [
          { kind: 'dust-rhino', alive: 3 },
          { kind: 'grass-hyena', alive: 11 },
        ],
      },
      {
        name: 'SunkenTemple',
        kinds: [
          { kind: 'bronze-sentinel', alive: 4 },
          { kind: 'sun-scarab', alive: 6 },
        ],
      },
      {
        name: 'ThawRivers',
        kinds: [
          { kind: 'melt-newt', alive: 9 },
          { kind: 'mud-toad', alive: 3 },
        ],
      },
      {
        name: 'TrollVillage',
        kinds: [
          { kind: 'moss-troll', alive: 3 },
          { kind: 'troll-raider', alive: 8 },
        ],
      },
      { name: 'VersHeart', kinds: [{ kind: 'bloom-thrall', alive: 6 }] },
      {
        name: 'Wastes',
        kinds: [
          { kind: 'mirage', alive: 4 },
          { kind: 'salt-husk', alive: 3 },
          { kind: 'waste-vulture', alive: 6 },
        ],
      },
      { name: 'WestMeadow', kinds: [{ kind: 'ghost', alive: 3 }] },
      {
        name: 'WheatFields',
        kinds: [
          { kind: 'chaff-rat', alive: 12 },
          { kind: 'noon-witch', alive: 3 },
        ],
      },
      { name: 'WreckersHut', kinds: [{ kind: 'wrecker', alive: 2 }] },
    ]);
  });

  it('leave out a night-only spawn and a boss-only room', () => {
    const spawn = { id: 'spawn-1', x: 0, z: 0, width: 4, depth: 4, maxAlive: 3, eliteChance: 0 };
    expect(
      bountyLands([
        outdoorSector('Moor', { x: 0, z: 0 }, { monsterSpawns: [{ ...spawn, kind: 'wolf', hours: 'night' }] }),
        interiorSector('Chamber', { monsterSpawns: [{ ...spawn, kind: 'necromancer', maxAlive: 1 }] }),
      ]),
    ).toEqual([]);
  });

  it("count a rare's spawn, one slower to come back than its kind, only for a kind no other spawn keeps, and ask for one of it", () => {
    const spawn = { id: 'spawn-1', x: 0, z: 0, width: 4, depth: 4, maxAlive: 3, eliteChance: 0 };
    const lands = bountyLands([
      outdoorSector(
        'Ford',
        { x: 0, z: 0 },
        {
          monsterSpawns: [
            { ...spawn, kind: 'mud-toad' },
            { ...spawn, id: 'ford-rare', kind: 'mud-toad', maxAlive: 1, respawnSeconds: 600 },
            { ...spawn, id: 'stag', kind: 'blossom-stag', maxAlive: 1, respawnSeconds: 750 },
            { ...spawn, id: 'quick', kind: 'melt-newt', respawnSeconds: 5 },
            { ...spawn, id: 'as-its-kind', kind: 'wolf', maxAlive: 2, respawnSeconds: monsterKind('wolf').respawnSeconds },
          ],
        },
      ),
    ]);
    expect(lands).toEqual([
      {
        name: 'Ford',
        kinds: [
          { kind: 'blossom-stag', alive: 1, rare: true },
          { kind: 'melt-newt', alive: 3 },
          { kind: 'mud-toad', alive: 3 },
          { kind: 'wolf', alive: 2 },
        ],
        wayLevel: 0,
      },
    ]);
    const asked = (kind: string) => DAYS.map((day) => dayBounties(day, lands)[0]!).find((bounty) => bounty.monsterKind === kind)!.count;
    expect([asked('blossom-stag'), asked('melt-newt'), asked('mud-toad')]).toEqual([1, 3, 3]);
  });

  it('know the strongest nightmare on the easiest way there from the bounty board, through doors and over shared sides but no corner, and leave out a land no way leads to', () => {
    const spawn = { id: 'spawn-1', x: 0, z: 0, width: 4, depth: 4, maxAlive: 3, eliteChance: 0 };
    const door = (id: string, sector: string, target: string) => ({ id, placement: id, anchor: 'main', target: { sector, door: target } });
    const at = (x: number, z: number) => ({ x: 20 * x, z: 20 * z });
    const lands = bountyLands([
      outdoorSector('Square', at(0, 0), { fixtures: [{ id: 'fixture-1', placement: 'board', service: 'bountyBoard' }] }),
      outdoorSector('Near', at(1, 0), { monsterSpawns: [{ ...spawn, kind: 'ghost' }], doors: [door('down', 'Cave', 'up')] }),
      interiorSector('Cave', { monsterSpawns: [{ ...spawn, kind: 'boar' }], doors: [door('up', 'Near', 'down')] }),
      outdoorSector('Beyond', at(2, 0), { monsterSpawns: [{ ...spawn, kind: 'wolf' }] }),
      outdoorSector('Corner', at(-1, -1), { monsterSpawns: [{ ...spawn, kind: 'ghost' }] }),
      outdoorSector('Graves', at(-1, 0), { monsterSpawns: [{ ...spawn, kind: 'skeleton-warrior' }] }),
      outdoorSector('Isle', at(9, 9), { monsterSpawns: [{ ...spawn, kind: 'ghost' }] }),
    ]);
    const levelOf = (kind: 'ghost' | 'skeleton-warrior'): number => monsterKind(kind).level;
    expect(Object.fromEntries(lands.map(({ name, wayLevel }) => [name, wayLevel]))).toEqual({
      Near: 0,
      Graves: 0,
      Cave: levelOf('ghost'),
      Beyond: levelOf('ghost'),
      Corner: levelOf('skeleton-warrior'),
    });
  });

  it("name every kind but a boss, a kind only a boss brings into its fight, and a comb's brood, each with a trophy to gather", () => {
    expect(MONSTER_KIND_IDS.filter(isBountyKindId)).toEqual(
      MONSTER_KIND_IDS.filter((kind) => bossMoves(kind) === undefined && !isSummonedKindId(kind) && !isBroodKindId(kind)),
    );
    expect(Object.keys(BOUNTY_KINDS)).toEqual(MONSTER_KIND_IDS.filter(isBountyKindId));
  });
});

describe('the bounties of a day', () => {
  const lands = bountyLands(loadSectorFixtures());
  const days = Array.from({ length: 1000 }, (_, index) => DAY + index);

  it("are one in each land, in the lands' order, the same for every reading of the same day and lands", () => {
    const bounties = dayBounties(DAY, lands);
    expect(bounties.map(({ land }) => land)).toEqual(lands.map(({ name }) => name));
    expect(bounties.every((bounty) => bounty.day === DAY)).toBe(true);
    expect(dayBounties(DAY, structuredClone(lands))).toEqual(bounties);
  });

  it('turn over from day to day, what each asks with them', () => {
    const boards = days.slice(0, 8).map((day) =>
      dayBounties(day, lands)
        .map(({ monsterKind, objective }) => `${monsterKind}:${objective}`)
        .join(),
    );
    expect(new Set(boards).size).toBeGreaterThan(1);
  });

  it('hold no two that one nightmare driven off or one trophy picked up advances together', () => {
    const clashing = [lands, [...lands, ...LANDS]].flatMap((of) =>
      days.flatMap((day) => {
        const bounties = dayBounties(day, of);
        return bounties.flatMap((a, index) => bounties.slice(index + 1).flatMap((b) => (clash(a, b) ? [[a, b]] : [])));
      }),
    );
    expect(clashing).toEqual([]);
  });

  it('turn a collect into a drive-off when another land rolled the same kind that day, and leave it when none did', () => {
    const day = days.find((candidate) => dayBounties(candidate, [ghostLand('Barrow')])[0]!.objective === 'collect');
    expect(day).toBeDefined();
    const sameKind = dayBounties(day!, [ghostLand('Barrow'), ghostLand('Fen')]);
    expect(sameKind.find(({ land }) => land === 'Barrow')?.objective).toBe('driveOff');
    const otherKind = dayBounties(day!, [ghostLand('Barrow'), { name: 'Fen', kinds: [{ kind: 'skeleton-warrior', alive: 2 }], wayLevel: 0 }]);
    expect(otherKind.find(({ land }) => land === 'Barrow')?.objective).toBe('collect');
  });

  it('are as many as the lands', () => {
    const many = Array.from({ length: 6 }, (_, index) => ghostLand(`Land${index}`));
    expect([0, 1, 3, 6].map((count) => dayBounties(DAY, many.slice(0, count)).length)).toEqual([0, 1, 3, 6]);
  });

  it("ask what the land keeps alive of the kind, at most ten, pay the kind's bounty for each, and about one in four an item at the land's highest tier", () => {
    const land: BountyLand = {
      name: 'Barrow',
      kinds: [
        { kind: 'ghost', alive: 2 },
        { kind: 'skeleton-warrior', alive: 12 },
      ],
      wayLevel: 0,
    };
    const asked = days.map((day) => dayBounties(day, [land])[0]!);
    expect(asked.find((bounty) => bounty.monsterKind === 'ghost')).toMatchObject({ count: 2, reward: { coins: 24 } });
    expect(asked.find((bounty) => bounty.monsterKind === 'skeleton-warrior')).toMatchObject({ count: 10, reward: { coins: 300 } });
    expect(new Set(asked.map(({ objective }) => objective))).toEqual(new Set(['driveOff', 'collect']));
    expect(new Set(asked.map(({ reward }) => reward.gear))).toEqual(new Set([undefined, 3]));
    expect(asked.filter(({ reward }) => reward.gear !== undefined).length / asked.length).toBeCloseTo(0.25, 1);
  });
});

describe('a bounty', () => {
  it('is a quest asking a drive-off in its land or trophies from anywhere', () => {
    expect(bountyQuest(ARENA)).toEqual({
      labelKey: 'Bounty: %@',
      objectives: [{ kind: 'driveOff', count: 6, monsterKind: 'ghost', sector: 'EdariaArena', labelKey: 'Drive off %@ Ghosts.' }],
      reward: { coins: 72 },
    });
    const [driveOff] = bountyQuest(ARENA).objectives;
    expect([drivesOff(driveOff!, 'ghost', 'EdariaArena'), drivesOff(driveOff!, 'ghost', 'NorthWood')]).toEqual([true, false]);
    expect(bountyQuest(GRAVEYARD).objectives).toEqual([
      { kind: 'collect', count: 4, monsterKind: 'skeleton-warrior', labelKey: 'Gather %@ Cracked Skulls from Skeleton Warriors.' },
    ]);
  });

  it('asks for one in the singular, in English and in German', () => {
    const one = [bountyQuest({ ...ARENA, count: 1 }), bountyQuest({ ...GRAVEYARD, count: 1 })].map(({ objectives }) => objectives[0]!.labelKey);
    expect(one).toEqual(['Drive off a Ghost.', 'Gather a Cracked Skull from Skeleton Warriors.']);
    expect(one.map((key) => lookupIn(coreCatalog, 'de', key, ['1']))).toEqual([
      'Vertreibe ein Gespenst.',
      'Sammle einen gesprungenen Schädel von Skelettkriegern.',
    ]);
    expect(bountyQuest({ ...ARENA, count: 2 }).objectives[0]!.labelKey).toBe('Drive off %@ Ghosts.');
  });

  it('pays its coins, and an uncommon item only when it pays one', () => {
    expect(bountyQuest(GRAVEYARD).reward).toStrictEqual({ coins: 120, gear: 3, gearRarity: 'uncommon' });
    expect(bountyQuest(ARENA).reward).toStrictEqual({ coins: 72 });
  });

  it('goes by an id naming its day and what it asks', () => {
    expect(bountyIdOf(GRAVEYARD)).toBe(`bounty:${DAY}:Graveyard:skeleton-warrior:collect`);
    expect([isBountyId(bountyIdOf(GRAVEYARD)), isBountyId('fighter-trial')]).toEqual([true, false]);
  });

  it('reads back from a stored definition of its id, paying an item or not, and not from one of a kind no bounty names or of a tier this build does not know', () => {
    const stored = (bounty: object, questId = bountyIdOf(GRAVEYARD)) => storedBounty(JSON.parse(JSON.stringify(bounty)), questId);
    expect(stored(GRAVEYARD)).toEqual(GRAVEYARD);
    expect(stored(ARENA, bountyIdOf(ARENA))).toStrictEqual(ARENA);
    expect(bountyOf(ARENA)).toStrictEqual(ARENA);
    expect(bountyOf({ ...GRAVEYARD, monsterKind: 'necromancer' })).toBeUndefined();
    expect(bountyOf({ ...GRAVEYARD, reward: { coins: 1, gear: 9 } })).toBeUndefined();
    expect([storedBounty(null, bountyIdOf(GRAVEYARD)), stored([]), stored({ ...GRAVEYARD, count: 0 }), stored(ARENA)]).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
  });

  it('is retired, not refused, when its stored definition is sound but of a kind this build no longer knows, and refused for a tier this build does not know', () => {
    const dragon = { ...GRAVEYARD, monsterKind: 'dragon' };
    const dragonId = `bounty:${DAY}:Graveyard:dragon:collect` as const;
    expect(storedBounty(dragon, dragonId)).toBe('retired');
    expect(storedBounty({ ...GRAVEYARD, reward: { coins: 1, gear: 9 } }, bountyIdOf(GRAVEYARD))).toBeUndefined();
    expect([storedBounty(dragon, bountyIdOf(GRAVEYARD)), storedBounty({ ...dragon, count: 0 }, dragonId)]).toEqual([undefined, undefined]);
  });

  it('is retired only when every field but its kind is sound, whatever order the fields are judged in', () => {
    const badTier = { coins: 1, gear: 9 };
    const dragon = { ...GRAVEYARD, monsterKind: 'dragon' };
    const dragonId = `bounty:${DAY}:Graveyard:dragon:collect` as const;
    expect([
      storedBounty({ ...dragon, reward: badTier }, dragonId),
      storedBounty(dragon, dragonId),
      storedBounty({ ...GRAVEYARD, reward: badTier }, bountyIdOf(GRAVEYARD)),
      storedBounty(GRAVEYARD, bountyIdOf(GRAVEYARD)),
    ]).toEqual([undefined, 'retired', undefined, GRAVEYARD]);
  });
});

describe("a dreamer's bounties of the day", () => {
  const lands = bountyLands(loadSectorFixtures());
  const ids = Array.from({ length: 40 }, (_, index) => `dreamer-${index}`);
  const chosen = (day: number, level: number, id = 'ada', of = lands): Bounty[] => chosenBounties(day, of, { id, level }, []);
  const landOf = (bounty: Bounty): BountyLand => lands.find(({ name }) => name === bounty.land)!;
  const strongest = (bounty: Bounty): number => Math.max(...landOf(bounty).kinds.map(({ kind }) => monsterKind(kind).level));
  const everyChoice = (level: number): Bounty[][] => ids.flatMap((id) => DAYS.slice(0, 20).map((day) => chosen(day, level, id)));

  it.each([1, 5, 9, 12, 15])('are three of the day in three lands and of three kinds that suit a dreamer of level %i', (level) => {
    for (const three of everyChoice(level)) {
      const [first] = three;
      const ofDay = dayBounties(first!.day, lands);
      expect([three.length, new Set(three.map(({ land }) => land)).size, new Set(three.map(({ monsterKind: kind }) => kind)).size]).toEqual([3, 3, 3]);
      for (const bounty of three) {
        expect(ofDay).toContainEqual(bounty);
        expect(strongest(bounty)).toBeLessThanOrEqual(level + 2);
        expect(bountyExperience(bounty, level), `${bounty.land} at level ${level}`).toBeGreaterThan(0);
      }
    }
  });

  it('are three for a dreamer past the last built land, the nearest to their level, paying experience or not', () => {
    for (const level of [20, 30]) {
      for (const three of everyChoice(level)) {
        expect(new Set(three.map(({ land }) => land)).size).toBe(3);
        expect(three.every(({ monsterKind: kind }) => monsterKind(kind).level >= 12)).toBe(true);
      }
    }
  });

  it('never lie past a land whose nightmares read red to the dreamer', () => {
    const autumn = (level: number): boolean => everyChoice(level).some((three) => three.some(({ land }) => land === 'AutumnWood'));
    // The Autumn Wood's strongest stand at level 12, past the Graveyard's of level 18.
    expect([autumn(10), autumn(13), autumn(15)]).toEqual([false, false, true]);
    const wall: BountyLand[] = [...['Near', 'Far'].map(ghostLand), { ...ghostLand('Behind'), wayLevel: 18 }];
    expect(
      chosen(DAY, 1, 'ada', wall)
        .map(({ land }) => land)
        .sort(),
    ).toEqual(['Far', 'Near']);
  });

  it('are the same for every reading of the day, the lands, and the dreamer, and differ between days and between dreamers', () => {
    expect(chosenBounties(DAY, structuredClone(lands), { id: 'ada', level: 5 }, [])).toEqual(chosen(DAY, 5));
    const said = (three: Bounty[]): string => three.map(bountyIdOf).sort().join();
    expect(
      new Set(
        DAYS.slice(0, 8).map((day) =>
          chosen(day, 5)
            .map(({ land }) => land)
            .sort()
            .join(),
        ),
      ).size,
    ).toBeGreaterThan(1);
    expect(new Set(ids.map((id) => said(chosen(DAY, 5, id)))).size).toBeGreaterThan(1);
  });

  it('share a kind only where the lands leave no other, and are fewer than three only in a world of fewer lands', () => {
    const wolves: BountyLand = { name: 'Den', kinds: [{ kind: 'wolf', alive: 2 }], wayLevel: 0 };
    for (const day of DAYS.slice(0, 20)) {
      expect(chosen(day, 6, 'ada', [...LANDS, wolves]).map(({ land }) => land)).toContain('Den');
      expect(new Set(chosen(day, 5, 'ada', LANDS).map(({ land }) => land)).size).toBe(3);
    }
    expect([0, 1, 2, 3].map((count) => chosen(DAY, 5, 'ada', LANDS.slice(0, count)).length)).toEqual([0, 1, 2, 3]);
  });

  it('add up to three with those the dreamer has already, in other lands and of other kinds', () => {
    for (const day of DAYS.slice(0, 20)) {
      const [first, second, third] = chosen(day, 5) as [Bounty, Bounty, Bounty];
      const rest = chosenBounties(day, lands, { id: 'ada', level: 5 }, [first]);
      expect(rest).toHaveLength(2);
      expect(rest.some((bounty) => bounty.land === first.land || bounty.monsterKind === first.monsterKind)).toBe(false);
      expect(chosenBounties(day, lands, { id: 'ada', level: 5 }, [first, second, third])).toEqual([]);
    }
  });

  describe('in the quest log', () => {
    const log = withBoardDay(NO_QUESTS, DAY, lands, { id: 'ada', level: 5 }).log;

    it('are chosen as the day begins, and kept for it over a level risen, a rejoin, and lands that changed', () => {
      expect(log.bounties).toEqual(chosen(DAY, 5));
      for (const [level, of] of [
        [5, lands],
        [9, lands],
        [5, lands.slice(0, 4)],
      ] as const) {
        expect(withBoardDay(log, DAY, of, { id: 'ada', level })).toEqual({ log, ranOut: 0 });
      }
      expect(withBoardDay(log, DAY + 1, lands, { id: 'ada', level: 9 }).log.bounties).toEqual(chosen(DAY + 1, 9));
    });

    it('count one held or turned in under a log saved before they were chosen, the held one among them', () => {
      const held: Bounty = { ...ARENA, land: 'Hive', monsterKind: 'hive-guard' };
      const before: QuestLog = { ...withAcceptedBounty(NO_QUESTS, held), done: ['fighter-trial', bountyIdOf(GRAVEYARD)] };
      const { bounties, active, done } = withBoardDay(before, DAY, lands, { id: 'ada', level: 5 }).log;
      expect([active, done]).toEqual([before.active, before.done]);
      expect(bounties).toHaveLength(2);
      expect(bounties[0]).toEqual(held);
      expect([held.land, GRAVEYARD.land]).not.toContain(bounties[1]!.land);
      const three: QuestLog = { ...withAcceptedBounty(withAcceptedBounty(NO_QUESTS, held), ARENA), done: [bountyIdOf(GRAVEYARD)] };
      expect(withBoardDay(three, DAY, lands, { id: 'ada', level: 5 }).log.bounties).toEqual([held, ARENA]);
    });

    it('are chosen anew only where a deploy took one from the world', () => {
      const [gone, ...others] = log.bounties as [Bounty, ...Bounty[]];
      const without = lands.filter(({ name }) => name !== gone.land);
      const kept = withBountyLands(log, without);
      expect(kept).toEqual({ log: { ...log, bounties: others }, retired: 0 });
      const { bounties } = withBoardDay(kept.log, DAY, without, { id: 'ada', level: 5 }).log;
      expect(bounties.slice(0, 2)).toEqual(others);
      expect(bounties).toHaveLength(3);
    });
  });
});

describe('where a bounty is offered and turned in', () => {
  const barrow: Bounty = { ...ARENA, land: 'Barrow' };
  const keeper = { id: KEEPERS['Barrow']! };
  const neighbor = { id: KEEPERS['Fen']! };

  it("is offered by the board, whatever its land, and by its land's keeper alone", () => {
    const landsAt = (carrier: QuestCarrier) => bountiesOfferedAt(carrier, [barrow, ARENA, GRAVEYARD]).map(({ land }) => land);
    expect([landsAt(board), landsAt(keeper), landsAt(neighbor)]).toEqual([['Barrow', 'EdariaArena', 'Graveyard'], ['Barrow'], []]);
  });

  it("is turned in only at its land's keeper, and at the board while its land has none", () => {
    expect([bountyTurnedInAt(barrow, keeper), bountyTurnedInAt(barrow, board), bountyTurnedInAt(barrow, neighbor)]).toEqual([true, false, false]);
    expect([bountyTurnedInAt(ARENA, board), bountyTurnedInAt(ARENA, keeper)]).toEqual([true, false]);
    expect([bountyKeeper(barrow), bountyKeeper(ARENA)]).toEqual([KEEPERS['Barrow'], undefined]);
  });

  it('marks the board and its keeper while it is left to take, and once done only where it is turned in', () => {
    const left: QuestLog = { ...NO_QUESTS, bounties: [barrow] };
    const marks = (log: QuestLog) => [board, keeper, neighbor].map((carrier) => markerFor(carrier, log, NOBODY));
    expect(marks(left)).toEqual(['bountyOffer', 'bountyOffer', undefined]);
    const taken = withAcceptedBounty(left, barrow);
    expect(marks(taken)).toEqual([undefined, 'inProgress', undefined]);
    expect(marks(advancedQuests(taken, () => barrow.count))).toEqual([undefined, 'bountyTurnIn', undefined]);
  });
});

describe('a bounty in the quest log', () => {
  const taken = withAcceptedBounty(NO_QUESTS, GRAVEYARD);

  it('is held by its definition, counted as a quest is, and turned in once done', () => {
    expect(taken).toEqual({ active: [{ questId: bountyIdOf(GRAVEYARD), progress: [0], definition: GRAVEYARD }], done: [], bounties: [] });
    expect(collectsTrophy(taken, 'skeleton-warrior')).toBe(true);
    const done = advancedQuests(taken, (objective, progress) => (objective.kind === 'collect' ? progress + 9 : progress));
    expect(done.active[0]?.progress).toEqual([4]);
    expect([questComplete(done.active[0]!), turnInFor(bountyIdOf(GRAVEYARD), done, NO_PROGRESSION)]).toEqual([true, done.active[0]]);
    expect(withTurnedIn(done, bountyIdOf(GRAVEYARD))).toEqual({ active: [], done: [bountyIdOf(GRAVEYARD)], bounties: [] });
  });

  it('is given up as its land no longer keeps its kind, the land kept or gone, and kept while it does', () => {
    const log: QuestLog = { active: [{ questId: 'into-the-crypt', progress: [0] }, ...withAcceptedBounty(taken, ARENA).active], done: [], bounties: [] };
    const arena: BountyLand = { name: 'EdariaArena', kinds: [{ kind: 'ghost', alive: 3 }], wayLevel: 0 };
    const graveyard = (kind: Bounty['monsterKind']): BountyLand => ({ name: 'Graveyard', kinds: [{ kind, alive: 2 }], wayLevel: 0 });
    expect(withBountyLands(log, [arena, graveyard('skeleton-warrior')])).toEqual({ log, retired: 0 });
    const keptArena = { log: { active: [log.active[0], log.active[2]], done: [], bounties: [] }, retired: 1 };
    expect(withBountyLands(log, [arena, graveyard('skeleton-minion')])).toEqual(keptArena);
    expect(withBountyLands(log, [arena])).toEqual(keptArena);
  });

  it('is taken once a day: not while held or turned in, nor with the log full', () => {
    expect([mayTakeBounty(GRAVEYARD, NO_QUESTS), mayTakeBounty(GRAVEYARD, taken), mayTakeBounty(ARENA, taken)]).toEqual([true, false, true]);
    expect(mayTakeBounty(GRAVEYARD, { ...NO_QUESTS, done: [bountyIdOf(GRAVEYARD)] })).toBe(false);
    expect(mayTakeBounty(ARENA, committed(SOMNIO_PROTOCOL_CONSTANTS.maxActiveQuests))).toBe(false);
  });

  const [north, south, west] = ['NorthWood', 'PoppyMeadow', 'WestMeadow'].map((land): Bounty => ({ ...ARENA, land })) as [Bounty, Bounty, Bounty];
  const three: QuestLog = { ...NO_QUESTS, bounties: [north, south, west] };
  const lands = (log: QuestLog): string[] => log.bounties.map(({ land }) => land);

  it('given up stays among the three, to be taken again', () => {
    const givenUp = withoutQuest(withAcceptedBounty(three, south), bountyIdOf(south));
    expect(givenUp).toEqual(three);
    expect(mayTakeBounty(south, givenUp)).toBe(true);
  });

  it('shared takes the place of one not taken yet, never of one held or turned in, so no way leads to a fourth', () => {
    const holdingWest = withAcceptedBounty(three, west);
    expect(bountyReplacedBy(GRAVEYARD, holdingWest)).toBe(south);
    const shared = withAcceptedBounty(holdingWest, GRAVEYARD);
    expect([lands(shared), shared.active.map(({ questId }) => questId)]).toEqual([
      ['NorthWood', 'Graveyard', 'WestMeadow'],
      [bountyIdOf(west), bountyIdOf(GRAVEYARD)],
    ]);
    const turnedIn = withTurnedIn(shared, bountyIdOf(GRAVEYARD));
    expect(bountiesLeft(turnedIn)).toEqual([north]);
    const last = withAcceptedBounty(turnedIn, north);
    const another = { questId: bountyIdOf(GRAVEYARD_CRYPT), definition: GRAVEYARD_CRYPT };
    expect([bountiesLeft(last), shareOutcomeFor(another, last, NOBODY)]).toEqual([[], 'bountiesTaken']);
    // Giving one up leaves its place, which the next shared one takes.
    const again = withAcceptedBounty(withoutQuest(last, bountyIdOf(north)), GRAVEYARD_CRYPT);
    expect([lands(again), bountiesLeft(again)]).toEqual([['GraveyardCrypt', 'Graveyard', 'WestMeadow'], []]);
  });

  it("shared takes no one's place while it is one of their own", () => {
    expect(bountyReplacedBy(south, three)).toBeUndefined();
    expect(withAcceptedBounty(three, south).bounties).toEqual(three.bounties);
  });

  it('travels the quests frame with its definition, paying an item or not, beside the bounties of the day', () => {
    const both: QuestLog = { ...withAcceptedBounty(taken, ARENA), bounties: [GRAVEYARD, ARENA] };
    const frame = decodeSomnioMessage(encodeSomnioMessage({ tag: 'quests', payload: questsMessage(both) }));
    expect(frame.tag === 'quests' ? questsOf(frame.payload) : undefined).toStrictEqual(both);
  });

  it('is dropped from a quests frame whose definition is not the one its id names, or names a kind this build does not know', () => {
    const message = questsMessage({ ...taken, bounties: [ARENA, { ...GRAVEYARD, monsterKind: 'dragon' as never }] });
    const forged = { ...message, active: [{ ...message.active[0]!, definition: ARENA }] };
    expect([questsOf(forged).active, questsOf(message).bounties]).toEqual([[], [ARENA]]);
  });
});

describe('the marker of a bounty', () => {
  const own: QuestLog = { ...NO_QUESTS, bounties: [GRAVEYARD, ARENA] };

  it('is an offer while one of the three is left, and nothing once all are turned in', () => {
    expect(markerFor(board, own, NOBODY)).toBe('bountyOffer');
    expect(markerFor(board, withAcceptedBounty(own, GRAVEYARD), NOBODY)).toBe('bountyOffer');
    expect(markerFor(board, { ...own, done: [bountyIdOf(GRAVEYARD), bountyIdOf(ARENA)] }, NOBODY)).toBeUndefined();
    expect(markerFor(board, NO_QUESTS, NOBODY)).toBeUndefined();
  });

  it('shows where to return one held that is not finished yet, once each is taken or turned in', () => {
    const both = withAcceptedBounty(withAcceptedBounty(own, GRAVEYARD), ARENA);
    expect(markerFor(board, both, NOBODY)).toBe('inProgress');
    expect(markerFor(board, withTurnedIn(both, bountyIdOf(GRAVEYARD)), NOBODY)).toBe('inProgress');
  });

  it('asks for the turn-in of one that is done over one left or not finished yet, and only where it is turned in', () => {
    const done: QuestLog = { ...own, active: [{ questId: bountyIdOf(GRAVEYARD), progress: [4], definition: GRAVEYARD }] };
    expect(markerFor(board, done, NOBODY)).toBe('bountyTurnIn');
    expect(markerFor(board, withAcceptedBounty(done, ARENA), NOBODY)).toBe('bountyTurnIn');
    expect(markerFor({ id: 'npc:EdariaShop/mercus', service: 'shopkeeper' }, done, NOBODY)).toBeUndefined();
  });

  it('ready to turn in shows over a quest offered, gives way to one ready, and offered gives way to a quest offered', () => {
    const verna = { id: KEEPERS['Meadow']! };
    const meadow: Bounty = { ...ARENA, land: 'Meadow' };
    const done: QuestLog = { active: [{ questId: bountyIdOf(meadow), progress: [meadow.count], definition: meadow }], done: [], bounties: [meadow] };
    expect(markerFor(verna, { ...done, active: [] }, NOBODY)).toBe('offer');
    expect(markerFor(verna, done, NOBODY)).toBe('bountyTurnIn');
    const ofVerna = QUEST_IDS.filter((questId) => quest(questId).giver === verna.id && quest(questId).turnIn === verna.id);
    const held = (progress: number): QuestLog => ({
      ...done,
      active: [...done.active, ...ofVerna.map((questId) => ({ questId, progress: quest(questId).objectives.map(() => progress) }))],
    });
    expect(markerFor(verna, held(0), NOBODY)).toBe('bountyTurnIn');
    expect(markerFor(verna, held(1000), NOBODY)).toBe('turnIn');
  });
});
