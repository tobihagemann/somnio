import { SOMNIO_PROTOCOL_CONSTANTS, decodeSomnioMessage, encodeSomnioMessage } from '@somnio/protocol';
import { describe, expect, it, vi } from 'vitest';
import {
  BOUNTY_KINDS,
  boardBounties,
  boardDay,
  boardTurnsAt,
  bountyIdOf,
  bountyLands,
  bountyOf,
  bountiesOfferedAt,
  bountyQuest,
  bountyKeeper,
  bountyTurnedInAt,
  dayBounties,
  isBountyId,
  isBountyKindId,
  offeredBounty,
  storedBounty,
} from '../src/bounties.ts';
import type { Bounty, BountyLand } from '../src/bounties.ts';
import { coreCatalog, lookupIn } from '../src/catalog.ts';
import { NO_PROGRESSION } from '../src/progression.ts';
import { MONSTER_KIND_IDS, bossMoves, isSummonedKindId, monsterKind } from '../src/monsterKinds.ts';
import {
  NO_QUESTS,
  advancedQuests,
  bountiesClosed,
  bountiesOf,
  collectsTrophy,
  drivesOff,
  markerFor,
  mayShare,
  mayTakeBounty,
  questComplete,
  questsMessage,
  questsOf,
  shareOutcomeFor,
  turnInFor,
  withAcceptedBounty,
  withBountyLands,
  withTurnedIn,
  withoutQuest,
} from '../src/quests.ts';
import type { QuestCarrier, QuestLog } from '../src/quests.ts';
import type * as Lands from '../src/lands.ts';
import { NOBODY } from './support/questReader.ts';
import { loadSectorFixtures } from './support/sectorFixture.ts';

/** Two lands of the year with keepers of their own, standing in for the committed land table's keepers. */
const KEEPERS: Record<string, string> = { Barrow: 'npc:Barrow/keeper', Fen: 'npc:Fen/keeper' };

vi.mock('../src/lands.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof Lands>()),
  keeperOf: (sector: string) => KEEPERS[sector],
}));

const DAY = boardDay(Date.UTC(2026, 10, 16));

const GRAVEYARD: Bounty = { day: DAY, land: 'Graveyard', monsterKind: 'skeleton-warrior', objective: 'collect', count: 4, reward: { coins: 120, gear: 3 } };
const ARENA: Bounty = { day: DAY, land: 'EdariaArena', monsterKind: 'ghost', objective: 'driveOff', count: 6, reward: { coins: 72 } };

const board = { id: 'fixture:EdariaSquare/fixture-1', service: 'bountyBoard' } as const;

/** Whether one nightmare driven off, or one trophy picked up, would advance both bounties. */
function clash(a: Bounty, b: Bounty): boolean {
  return a.monsterKind === b.monsterKind && (a.objective === 'collect' || b.objective === 'collect' || a.land === b.land);
}

/** A log holding `count` committed quests and no bounty. */
function committed(count: number): QuestLog {
  return { active: Array.from({ length: count }, () => ({ questId: 'into-the-crypt' as const, progress: [0] })), done: [] };
}

function ghostLand(name: string): BountyLand {
  return { name, kinds: [{ kind: 'ghost', alive: 3 }] };
}

/** Eight lands, two with keepers, more than the board posts. */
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
    expect(bountyLands(loadSectorFixtures())).toEqual([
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
      { name: 'EdariaArena', kinds: [{ kind: 'ghost', alive: 3 }] },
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
      { name: 'NorthMeadow', kinds: [{ kind: 'ghost', alive: 3 }] },
      {
        name: 'NorthWood',
        kinds: [
          { kind: 'bogey', alive: 1 },
          { kind: 'wolf', alive: 4 },
        ],
      },
      { name: 'Orchards', kinds: [{ kind: 'orchard-crow', alive: 6 }] },
      {
        name: 'OvergrownRuin',
        kinds: [
          { kind: 'bud-shaman', alive: 3 },
          { kind: 'thorn-warden', alive: 8 },
        ],
      },
      { name: 'SouthMeadow', kinds: [{ kind: 'ghost', alive: 3 }] },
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
      { name: 'WestMeadow', kinds: [{ kind: 'ghost', alive: 3 }] },
    ]);
  });

  it('leave out a night-only spawn and a boss-only room', () => {
    const spawn = { id: 'spawn-1', x: 0, z: 0, width: 4, depth: 4, maxAlive: 3, eliteChance: 0 };
    expect(
      bountyLands([
        { name: 'Moor', monsterSpawns: [{ ...spawn, kind: 'wolf', hours: 'night' }] },
        { name: 'Chamber', monsterSpawns: [{ ...spawn, kind: 'necromancer', maxAlive: 1 }] },
      ]),
    ).toEqual([]);
  });

  it("count a rare's spawn, one slower to come back than its kind, only for a kind no other spawn keeps, and ask for one of it", () => {
    const spawn = { id: 'spawn-1', x: 0, z: 0, width: 4, depth: 4, maxAlive: 3, eliteChance: 0 };
    const lands = bountyLands([
      {
        name: 'Ford',
        monsterSpawns: [
          { ...spawn, kind: 'mud-toad' },
          { ...spawn, id: 'ford-rare', kind: 'mud-toad', maxAlive: 1, respawnSeconds: 600 },
          { ...spawn, id: 'stag', kind: 'blossom-stag', maxAlive: 1, respawnSeconds: 750 },
          { ...spawn, id: 'quick', kind: 'melt-newt', respawnSeconds: 5 },
          { ...spawn, id: 'as-its-kind', kind: 'wolf', maxAlive: 2, respawnSeconds: monsterKind('wolf').respawnSeconds },
        ],
      },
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
      },
    ]);
    const asked = (kind: string) => DAYS.map((day) => dayBounties(day, lands)[0]!).find((bounty) => bounty.monsterKind === kind)!.count;
    expect([asked('blossom-stag'), asked('melt-newt'), asked('mud-toad')]).toEqual([1, 3, 3]);
  });

  it('name every kind but a boss and a kind only a boss brings into its fight, each with a trophy to gather', () => {
    expect(MONSTER_KIND_IDS.filter(isBountyKindId)).toEqual(MONSTER_KIND_IDS.filter((kind) => bossMoves(kind) === undefined && !isSummonedKindId(kind)));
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

  it('fit a quests frame with every land the world is built out to', () => {
    expect(lands.length).toBeLessThanOrEqual(SOMNIO_PROTOCOL_CONSTANTS.maxBounties);
    expect(SOMNIO_PROTOCOL_CONSTANTS.maxBounties).toBeGreaterThanOrEqual(40);
  });

  it('turn over from day to day, what each asks with them', () => {
    const boards = days.slice(0, 8).map((day) =>
      dayBounties(day, lands)
        .map(({ monsterKind, objective }) => `${monsterKind}:${objective}`)
        .join(),
    );
    expect(new Set(boards).size).toBeGreaterThan(1);
  });

  it('never offer two that one nightmare driven off or one trophy picked up advances together, keepers or none', () => {
    const clashing = [lands, [...lands, ...LANDS]].flatMap((of) =>
      days.flatMap((day) => {
        const bounties = dayBounties(day, of);
        const offered = bounties.filter((bounty) => offeredBounty(bounties, bountyIdOf(bounty)) === bounty);
        return offered.flatMap((a, index) => offered.slice(index + 1).flatMap((b) => (clash(a, b) ? [[a, b]] : [])));
      }),
    );
    expect(clashing).toEqual([]);
  });

  it("post on the board, while no land has a keeper, what the board's three lands alone would roll", () => {
    const changed = days.filter((day) => {
      const posted = boardBounties(dayBounties(day, lands)).sort((a, b) => (a.land < b.land ? -1 : 1));
      const alone = dayBounties(
        day,
        lands.filter(({ name }) => posted.some(({ land }) => land === name)),
      );
      return JSON.stringify(alone) !== JSON.stringify(posted);
    });
    expect(changed).toEqual([]);
  });

  it("turn an offered collect into a drive-off when a keeper's land the board leaves off rolled the same kind, and not for a land offered nowhere", () => {
    const glade = ghostLand('Glade');
    const others = ['Den', 'Pit', 'Bog'].map((name): BountyLand => ({ name, kinds: [{ kind: 'wolf', alive: 2 }] }));
    const gladeCollects = (day: number, beside: BountyLand) => {
      const bounties = dayBounties(day, [beside, glade, ...others]);
      const posted = boardBounties(bounties).map(({ land }) => land);
      const rolledCollect = dayBounties(day, [glade])[0]!.objective === 'collect';
      return rolledCollect && posted.includes('Glade') && !posted.includes(beside.name) ? bounties.find(({ land }) => land === 'Glade')!.objective : undefined;
    };
    const besideKeeper = days.map((day) => gladeCollects(day, ghostLand('Barrow'))).filter((objective) => objective !== undefined);
    const besideNoOne = days.map((day) => gladeCollects(day, ghostLand('Moor'))).filter((objective) => objective !== undefined);
    expect(besideKeeper.length).toBeGreaterThan(0);
    expect(besideNoOne.length).toBeGreaterThan(0);
    expect(new Set(besideKeeper)).toEqual(new Set(['driveOff']));
    expect(new Set(besideNoOne)).toEqual(new Set(['collect']));
  });

  it('turn a collect into a drive-off when another bounty offered that day rolled the same kind, and leave it when none did', () => {
    const day = days.find((candidate) => dayBounties(candidate, [ghostLand('Barrow')])[0]!.objective === 'collect');
    expect(day).toBeDefined();
    const sameKind = dayBounties(day!, [ghostLand('Barrow'), ghostLand('Fen')]);
    expect(sameKind.find(({ land }) => land === 'Barrow')?.objective).toBe('driveOff');
    const otherKind = dayBounties(day!, [ghostLand('Barrow'), { name: 'Fen', kinds: [{ kind: 'skeleton-warrior', alive: 2 }] }]);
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
      objectives: [{ kind: 'driveOff', count: 6, monsterKind: 'ghost', sector: 'EdariaArena', labelKey: 'Drive off %@ Ghosts there.' }],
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
    expect(one).toEqual(['Drive off a Ghost there.', 'Gather a Cracked Skull from Skeleton Warriors.']);
    expect(one.map((key) => lookupIn(coreCatalog, 'de', key, ['1']))).toEqual([
      'Vertreibe dort ein Gespenst.',
      'Sammle einen gesprungenen Schädel von Skelettkriegern.',
    ]);
    expect(bountyQuest({ ...ARENA, count: 2 }).objectives[0]!.labelKey).toBe('Drive off %@ Ghosts there.');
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

describe("the board's bounties", () => {
  const posted = (day: number, of = LANDS) => boardBounties(dayBounties(day, of)).map(({ land }) => land);

  it('are three of the day, chosen from the day alone, so the same for every dreamer and every order of the list', () => {
    const bounties = dayBounties(DAY, LANDS);
    const board3 = boardBounties(bounties);
    expect(board3).toHaveLength(3);
    expect(new Set(board3.map(({ land }) => land)).size).toBe(3);
    expect(board3.every((bounty) => bounties.includes(bounty))).toBe(true);
    expect(boardBounties(structuredClone(bounties).reverse())).toEqual(board3);
    expect(bountiesOfferedAt(board, bounties)).toEqual(bounties.filter((bounty) => board3.includes(bounty)));
  });

  it("are posted in the order the day's seed shuffles the lands to", () => {
    expect(posted(DAY)).toEqual(['Land5', 'Fen', 'Land3']);
  });

  it('turn over from day to day', () => {
    expect(new Set(DAYS.slice(0, 8).map((day) => posted(day).sort().join())).size).toBeGreaterThan(1);
  });

  it('are every bounty of the day while there are three or fewer', () => {
    expect([0, 1, 2, 3].map((count) => posted(DAY, LANDS.slice(0, count)).sort())).toEqual(
      [0, 1, 2, 3].map((count) => LANDS.slice(0, count).map(({ name }) => name)),
    );
  });
});

describe('where a bounty is offered and turned in', () => {
  const barrow: Bounty = { ...ARENA, land: 'Barrow' };
  const keeper = { id: KEEPERS['Barrow']! };
  const neighbor = { id: KEEPERS['Fen']! };
  /** A day whose board posts Barrow's bounty or not, and the day's bounties. */
  const dayWhere = (postsBarrow: boolean): Bounty[] => {
    const day = DAYS.find((candidate) => boardBounties(dayBounties(candidate, LANDS)).some(({ land }) => land === 'Barrow') === postsBarrow);
    return dayBounties(day!, LANDS);
  };
  const landsAt = (carrier: QuestCarrier, bounties: readonly Bounty[]) => bountiesOfferedAt(carrier, bounties).map(({ land }) => land);

  it("is offered by its land's keeper every day, whether or not the board posts it, and by no other keeper", () => {
    for (const bounties of [dayWhere(true), dayWhere(false)]) {
      expect([landsAt(keeper, bounties), landsAt(neighbor, bounties)]).toEqual([['Barrow'], ['Fen']]);
    }
    expect(landsAt(board, dayWhere(true))).toContain('Barrow');
    expect(landsAt(board, dayWhere(false))).not.toContain('Barrow');
  });

  it('is offered nowhere when the board did not post it and its land has no keeper, so it is neither taken nor shared', () => {
    const bounties = dayBounties(DAY, LANDS);
    const unposted = bounties.find((bounty) => KEEPERS[bounty.land] === undefined && !boardBounties(bounties).includes(bounty))!;
    const questId = bountyIdOf(unposted);
    expect([board, keeper, neighbor].some((carrier) => bountiesOfferedAt(carrier, bounties).includes(unposted))).toBe(false);
    expect(offeredBounty(bounties, questId)).toBeUndefined();
    expect(mayShare(questId, offeredBounty(bounties, questId))).toBe(false);
    const keptByBarrow = bounties.find(({ land }) => land === 'Barrow')!;
    expect(offeredBounty(bounties, bountyIdOf(keptByBarrow))).toBe(keptByBarrow);
  });

  it('counts the bounties taken from the board and from a keeper together toward the three a day', () => {
    const bounties = dayWhere(false);
    const [first, second] = boardBounties(bounties) as [Bounty, Bounty];
    const twoFromBoard = [first, second].reduce(withAcceptedBounty, NO_QUESTS);
    expect([markerFor(board, twoFromBoard, NOBODY, bounties), markerFor(keeper, twoFromBoard, NOBODY, bounties)]).toEqual(['offer', 'offer']);
    const andKeepers = withAcceptedBounty(
      twoFromBoard,
      bounties.find(({ land }) => land === 'Barrow')!,
    );
    expect(markerFor(board, andKeepers, NOBODY, bounties)).toBe('inProgress');
    expect(bounties.filter((bounty) => mayTakeBounty(bounty, andKeepers))).toEqual([]);
  });

  it("is turned in only at its land's keeper, and at the board while its land has none", () => {
    expect([bountyTurnedInAt(barrow, keeper), bountyTurnedInAt(barrow, board), bountyTurnedInAt(barrow, neighbor)]).toEqual([true, false, false]);
    expect([bountyTurnedInAt(ARENA, board), bountyTurnedInAt(ARENA, keeper)]).toEqual([true, false]);
    expect([bountyKeeper(barrow), bountyKeeper(ARENA)]).toEqual([KEEPERS['Barrow'], undefined]);
  });

  it('marks the keeper as the board does, and asks for the turn-in only where the bounty is turned in', () => {
    const done = { active: [{ questId: bountyIdOf(barrow), progress: [barrow.count], definition: barrow }], done: [] };
    expect([markerFor(keeper, NO_QUESTS, NOBODY, [barrow]), markerFor(neighbor, NO_QUESTS, NOBODY, [barrow])]).toEqual(['offer', undefined]);
    expect([markerFor(keeper, done, NOBODY, []), markerFor(board, done, NOBODY, []), markerFor(neighbor, done, NOBODY, [])]).toEqual([
      'turnIn',
      undefined,
      undefined,
    ]);
  });
});

describe('a bounty in the quest log', () => {
  const taken = withAcceptedBounty(NO_QUESTS, GRAVEYARD);

  it('is held by its definition, counted as a quest is, and turned in once done', () => {
    expect(taken).toEqual({ active: [{ questId: bountyIdOf(GRAVEYARD), progress: [0], definition: GRAVEYARD }], done: [] });
    expect(collectsTrophy(taken, 'skeleton-warrior')).toBe(true);
    const done = advancedQuests(taken, (objective, progress) => (objective.kind === 'collect' ? progress + 9 : progress));
    expect(done.active[0]?.progress).toEqual([4]);
    expect([questComplete(done.active[0]!), turnInFor(bountyIdOf(GRAVEYARD), done, NO_PROGRESSION)]).toEqual([true, done.active[0]]);
    expect(withTurnedIn(done, bountyIdOf(GRAVEYARD))).toEqual({ active: [], done: [bountyIdOf(GRAVEYARD)] });
  });

  it('is given up as its land no longer keeps its kind, the land kept or gone, and kept while it does', () => {
    const log: QuestLog = { active: [{ questId: 'into-the-crypt', progress: [0] }, ...withAcceptedBounty(taken, ARENA).active], done: [] };
    const arena: BountyLand = { name: 'EdariaArena', kinds: [{ kind: 'ghost', alive: 3 }] };
    const graveyard = (kind: Bounty['monsterKind']): BountyLand => ({ name: 'Graveyard', kinds: [{ kind, alive: 2 }] });
    expect(withBountyLands(log, [arena, graveyard('skeleton-warrior')])).toEqual({ log, retired: 0 });
    const keptArena = { log: { active: [log.active[0], log.active[2]], done: [] }, retired: 1 };
    expect(withBountyLands(log, [arena, graveyard('skeleton-minion')])).toEqual(keptArena);
    expect(withBountyLands(log, [arena])).toEqual(keptArena);
  });

  it('is taken once a day: not while held or turned in, nor with the log full', () => {
    expect([mayTakeBounty(GRAVEYARD, NO_QUESTS), mayTakeBounty(GRAVEYARD, taken), mayTakeBounty(ARENA, taken)]).toEqual([true, false, true]);
    expect(mayTakeBounty(GRAVEYARD, { active: [], done: [bountyIdOf(GRAVEYARD)] })).toBe(false);
    expect(mayTakeBounty({ ...GRAVEYARD, day: DAY + 1 }, { active: [], done: [bountyIdOf(GRAVEYARD)] })).toBe(true);
    expect(mayTakeBounty(ARENA, committed(SOMNIO_PROTOCOL_CONSTANTS.maxActiveQuests))).toBe(false);
  });

  // Three of the day taken from an earlier roll of its board, one turned in and two held.
  const [north, south, west] = ['NorthWood', 'SouthMeadow', 'WestMeadow'].map((land): Bounty => ({ ...ARENA, land })) as [Bounty, Bounty, Bounty];
  const capped = withAcceptedBounty(withAcceptedBounty({ active: [], done: [bountyIdOf(north)] }, south), west);

  it('is taken at most three a day, held and turned in together, by an earlier roll of the board too', () => {
    expect(mayTakeBounty(GRAVEYARD, capped)).toBe(false);
    expect(markerFor(board, capped, NOBODY, [GRAVEYARD])).toBe('inProgress');
    expect(shareOutcomeFor(bountyIdOf(GRAVEYARD), GRAVEYARD, capped, NOBODY)).toBe('cannotYet');
    expect(
      shareOutcomeFor(
        bountyIdOf(GRAVEYARD),
        GRAVEYARD,
        { ...capped, active: [...capped.active, ...committed(SOMNIO_PROTOCOL_CONSTANTS.maxActiveQuests - capped.active.length).active] },
        NOBODY,
      ),
    ).toBe('logFull');
    const finished = { ...capped, active: [{ ...capped.active[0]!, progress: [ARENA.count] }, capped.active[1]!] };
    expect(markerFor(board, finished, NOBODY, [GRAVEYARD])).toBe('turnIn');
  });

  it('counts only the bounties of its own day toward the three', () => {
    expect(mayTakeBounty({ ...GRAVEYARD, day: DAY + 1 }, capped)).toBe(true);
    const earlier = [north, south, west].map((bounty) => bountyIdOf({ ...bounty, day: DAY - 1 }));
    expect(mayTakeBounty(GRAVEYARD, { active: [], done: [bountyIdOf(north), bountyIdOf(south), ...earlier] })).toBe(true);
  });

  it('closes the day at three until one held is given up, or until the board turns once three are turned in', () => {
    const doneIds = [north, south, west].map(bountyIdOf);
    const four = [north, south, west, GRAVEYARD].reduce(withAcceptedBounty, NO_QUESTS);
    const without = (log: QuestLog, bounty: Bounty): QuestLog => withoutQuest(log, bountyIdOf(bounty));
    expect([
      bountiesClosed(DAY, without(capped, west)),
      bountiesClosed(DAY, capped),
      bountiesClosed(DAY, withAcceptedBounty({ active: [], done: doneIds.slice(0, 2) }, west)),
      bountiesClosed(DAY, { active: [], done: doneIds }),
      bountiesClosed(DAY, withAcceptedBounty({ active: [], done: doneIds }, GRAVEYARD)),
    ]).toEqual([undefined, 'giveUpOne', 'giveUpOne', 'nextDay', 'nextDay']);
    expect([bountiesClosed(DAY, four), bountiesClosed(DAY, without(four, north)), bountiesClosed(DAY, without(without(four, north), south))]).toEqual([
      'giveUpOne',
      'giveUpOne',
      undefined,
    ]);
  });

  it('travels the quests frame with its definition, paying an item or not, beside the bounties of the day', () => {
    const both = withAcceptedBounty(taken, ARENA);
    const frame = decodeSomnioMessage(encodeSomnioMessage({ tag: 'quests', payload: questsMessage(both, [GRAVEYARD, ARENA]) }));
    expect(frame.tag === 'quests' ? [questsOf(frame.payload), bountiesOf(frame.payload)] : undefined).toStrictEqual([both, [GRAVEYARD, ARENA]]);
  });

  it('is dropped from a quests frame whose definition is not the one its id names, or names a kind this build does not know', () => {
    const message = questsMessage(taken, [ARENA, { ...GRAVEYARD, monsterKind: 'dragon' as never }]);
    const forged = { ...message, active: [{ ...message.active[0]!, definition: ARENA }] };
    expect([questsOf(forged).active, bountiesOf(message)]).toEqual([[], [ARENA]]);
  });
});

describe('the marker over a bounty board', () => {
  it("offers while the day's bounties hold one the dreamer has neither taken nor turned in, and nothing once all are turned in", () => {
    expect(markerFor(board, NO_QUESTS, NOBODY, [GRAVEYARD, ARENA])).toBe('offer');
    expect(markerFor(board, withAcceptedBounty(NO_QUESTS, GRAVEYARD), NOBODY, [GRAVEYARD, ARENA])).toBe('offer');
    expect(markerFor(board, { active: [], done: [bountyIdOf(GRAVEYARD), bountyIdOf(ARENA)] }, NOBODY, [GRAVEYARD, ARENA])).toBeUndefined();
    expect(markerFor(board, NO_QUESTS, NOBODY, [])).toBeUndefined();
  });

  it('shows where to return a bounty held that is not finished yet, once every bounty is taken or turned in', () => {
    const both = withAcceptedBounty(withAcceptedBounty(NO_QUESTS, GRAVEYARD), ARENA);
    expect(markerFor(board, both, NOBODY, [GRAVEYARD, ARENA])).toBe('inProgress');
    expect(markerFor(board, { active: both.active.slice(1), done: [bountyIdOf(GRAVEYARD)] }, NOBODY, [GRAVEYARD, ARENA])).toBe('inProgress');
  });

  it('asks for the turn-in of a bounty held that is done, whatever day it was taken on, over one not finished yet, and only over a board', () => {
    const done = { active: [{ questId: bountyIdOf(GRAVEYARD), progress: [4], definition: GRAVEYARD }], done: [] };
    expect(markerFor(board, done, NOBODY, [])).toBe('turnIn');
    expect(markerFor(board, withAcceptedBounty(done, ARENA), NOBODY, [GRAVEYARD, ARENA])).toBe('turnIn');
    expect(markerFor({ id: 'npc:EdariaShop/mercus', service: 'shopkeeper' }, done, NOBODY, [GRAVEYARD])).toBeUndefined();
  });
});
