import { describe, expect, it } from 'vitest';
import {
  NO_QUESTS,
  NO_SEEN_GROUND,
  OUTDOOR_SPACE_ID,
  QUEST_IDS,
  SEEN_CELL_METERS,
  SUMMONED_KINDS,
  bountyIdOf,
  distance,
  isSeen,
  monsterKind,
  npcEntityId,
  objectiveGoal,
  placedFixtures,
  quest,
  reveal,
  sectorOrigin,
  sectorPointInSpace,
  seenGrid,
  spaceIdOf,
  spawnArea,
  trialRole,
} from '@somnio/core';
import type { ActiveQuest, Bounty, MonsterKindId, Point, QuestId, QuestLog, Sector, SeenGround } from '@somnio/core';
import type { LootMessage, Role } from '@somnio/protocol';
import type { ClientEntity } from '@/client';
import { dotsOf, outdoorDoorOf, questMarks, standingMarks } from '@/ui/mapMarks';
import type { MapBodies, MapDot, MapQuestReader, QuestMarks } from '@/ui/mapMarks';
import { committedSectors } from '@/splash/sectors';
import { clientEntity } from './helpers/worldFixture';

const ALL_SEEN: SeenGround = new Map(
  committedSectors()
    .filter(({ kind }) => kind === 'outdoor')
    .map((sector) => {
      const { columns, rows } = seenGrid(sector);
      return [sector.name, new Uint8Array(Math.ceil((columns * rows) / 8)).fill(0xff)];
    }),
);

function sectorNamed(name: string): Sector {
  return committedSectors().find((sector) => sector.name === name)!;
}

/** Every land seen but those named. */
function seenBut(...names: string[]): SeenGround {
  return new Map([...ALL_SEEN].filter(([name]) => !names.includes(name)));
}

function placeOf(sector: string, point: Point): Point {
  return sectorPointInSpace(sectorNamed(sector), point);
}

function held(questId: QuestId, progress: number[] = [], handled?: string[]): ActiveQuest {
  return { questId, progress: quest(questId).objectives.map((_, index) => progress[index] ?? 0), ...(handled === undefined ? {} : { handled }) };
}

function log(active: ActiveQuest[], rest: Partial<QuestLog> = {}): QuestLog {
  return { ...NO_QUESTS, active, ...rest };
}

/** A log that offers nothing, so only what is held is marked. */
function onlyHeld(...active: ActiveQuest[]): QuestLog {
  return log(active, { done: QUEST_IDS.filter((questId) => !active.some((other) => other.questId === questId)) });
}

function reader(quests: QuestLog, role?: Role): MapQuestReader {
  return { quests, role, people: 'vigils' };
}

function marksOf(
  quests: QuestLog,
  { spaceId = OUTDOOR_SPACE_ID, seen = ALL_SEEN, role }: { spaceId?: string; seen?: SeenGround; role?: Role } = {},
): QuestMarks {
  return questMarks({ spaceId, seen }, reader(quests, role));
}

function nightmare(id: string, kind: MonsterKindId, sector: string, at: Point, overrides: Partial<ClientEntity> = {}): ClientEntity {
  return clientEntity({ id, kind: 'monster', name: monsterKind(kind).name, position: placeOf(sector, at), ...overrides });
}

function bodies(entities: ClientEntity[], rest: Partial<MapBodies> = {}): MapBodies {
  return { entities: new Map(entities.map((entity) => [entity.id, entity])), sensed: [], loot: new Map(), hunters: new Set(), ...rest };
}

/** The dots of the bodies alone, without the doors and the people that stand still. */
function bodyDots(
  quests: QuestLog,
  moving: MapBodies,
  { spaceId = OUTDOOR_SPACE_ID, seen = ALL_SEEN }: { spaceId?: string; seen?: SeenGround } = {},
): MapDot[] {
  const ground = { spaceId, seen };
  return dotsOf(ground, { doors: [], people: new Map() }, questMarks(ground, reader(quests)), moving);
}

const titles = (marks: readonly { says: { title: string } }[]): string[] => marks.map(({ says }) => says.title);

describe('the door outdoors a room is reached by', () => {
  it('is the opening outdoors of the room, or of the first room on the way out that opens outdoors', () => {
    expect(outdoorDoorOf('EdariaInn')).toMatchObject({ sector: 'EdariaSquare', doorId: 'to-edariainn' });
    expect(outdoorDoorOf('QueensCell')).toMatchObject({ sector: 'Hive', doorId: 'mound' });
    expect(outdoorDoorOf('SunmanesRest')).toMatchObject({ sector: 'LionDen', doorId: 'to-gnawedhall' });
    expect(outdoorDoorOf('GraveyardBurialChamber')).toEqual(outdoorDoorOf('GraveyardCrypt'));
  });

  it('is found for every committed room, on the ground of its sector, and for the space outdoors never', () => {
    const lost = committedSectors()
      .filter(({ kind }) => kind === 'interior')
      .filter(({ name }) => {
        const door = outdoorDoorOf(name);
        return door === undefined || !isSeen(ALL_SEEN, sectorNamed(door.sector), door.at);
      });
    expect(lost).toEqual([]);
    expect(outdoorDoorOf(OUTDOOR_SPACE_ID)).toBeUndefined();
    expect(outdoorDoorOf('NoSuchRoom')).toBeUndefined();
  });
});

describe('the doors and the people that stand still', () => {
  it('are marked outdoors on seen ground alone, a door by where it leads', () => {
    const { doors, people } = standingMarks({ spaceId: OUTDOOR_SPACE_ID, seen: NO_SEEN_GROUND });
    expect(titles(doors).sort()).toEqual([
      ...[
        'Arena',
        'Domed House',
        'Fighter Hall',
        'Healer Hall',
        'Inn',
        'Library',
        'Mystic Tower',
        'Narrow House',
        'Pointed House',
        'Red House',
        'Shop',
        'Turf House',
      ],
    ]);
    expect([...people.keys()].sort()).toEqual(
      sectorNamed('EdariaSquare')
        .npcs.map(({ id }) => npcEntityId('EdariaSquare', id))
        .sort(),
    );
    const all = standingMarks({ spaceId: OUTDOOR_SPACE_ID, seen: ALL_SEEN });
    expect(all.people.get('npc:BlossomMeadow/verna')).toMatchObject({ space: OUTDOOR_SPACE_ID, look: 'person', says: { title: 'Verna', lines: [] } });
  });

  it('are all of the room the player stands in, and none of any other', () => {
    const { doors, people } = standingMarks({ spaceId: 'EdariaInn', seen: NO_SEEN_GROUND });
    expect(doors.map(({ space, says }) => [space, says.title])).toEqual([['EdariaInn', 'Edaria']]);
    expect(people.size).toBe(sectorNamed('EdariaInn').npcs.length);
    expect([...people.values()].every(({ space }) => space === 'EdariaInn')).toBe(true);
  });
});

describe('the bodies marked', () => {
  const meadow = placeOf('BlossomMeadow', { x: 20, z: 20 });

  it('are standing dreamers in view, and the fallen only as they are sensed', () => {
    const others = [
      clientEntity({ id: 'self' }),
      clientEntity({ id: 'p1', kind: 'peer', name: 'Aurel', position: meadow, level: 12 }),
      clientEntity({ id: 'p2', kind: 'peer', name: 'Belin', position: meadow, condition: 'fallen' }),
      clientEntity({ id: 's1', kind: 'summon', name: 'Shade', position: meadow }),
    ];
    expect(bodyDots(NO_QUESTS, bodies(others), { seen: NO_SEEN_GROUND })).toEqual([
      { space: OUTDOOR_SPACE_ID, at: meadow, look: 'dreamer', says: { title: 'Aurel', lines: [] }, quests: [] },
    ]);
    const sensed = bodyDots(NO_QUESTS, bodies(others, { sensed: [{ name: 'Belin', x: 3, z: 4 }] }));
    expect(sensed.map(({ look, at, says }) => [look, at, says.title])).toEqual([
      ['dreamer', meadow, 'Aurel'],
      ['fallen', { x: 3, z: 4 }, 'Belin'],
    ]);
  });

  it('puts one of the people in view where they stand, once, on seen ground or in the room alone', () => {
    const outdoors = { x: meadow.x + 1, z: meadow.z };
    const inTheInn = { x: 2, z: 2 };
    const marked = (spaceId: string, seen: SeenGround, position: Point): Point[] => {
      const ground = { spaceId, seen };
      const verna = clientEntity({ id: 'npc:BlossomMeadow/verna', kind: 'npc', name: 'Verna', position });
      const dots = dotsOf(ground, standingMarks(ground), { asked: [] }, bodies([verna]));
      return dots.filter(({ says }) => says.title === 'Verna').map(({ at }) => at);
    };
    expect(marked(OUTDOOR_SPACE_ID, ALL_SEEN, outdoors)).toEqual([outdoors]);
    expect(marked(OUTDOOR_SPACE_ID, seenBut('BlossomMeadow'), outdoors)).toEqual([]);
    expect(marked('EdariaInn', NO_SEEN_GROUND, inTheInn)).toEqual([inTheInn]);
  });

  it("are the player's own drops by name, and none that lies there for anyone", () => {
    const contents: LootMessage['contents'] = { kind: 'trophy', monsterKind: 'petal-wisp' };
    const loot = new Map<string, LootMessage>([
      ['mine', { lootId: 'mine', x: 1, z: 2, contents }],
      ['anyones', { lootId: 'anyones', x: 2, z: 2, contents, shared: true }],
    ]);
    expect(bodyDots(NO_QUESTS, bodies([], { loot }))).toEqual([
      { space: OUTDOOR_SPACE_ID, at: { x: 1, z: 2 }, look: 'drop', says: { title: 'Wisp Petal', lines: [] }, quests: [] },
    ]);
  });

  it('are the nightmares after the player, wherever they stand, and no other that no quest asks for', () => {
    const at = { x: 20, z: 20 };
    const hare = nightmare('m1', 'meadow-hare', 'BlossomMeadow', at, { level: 4 });
    const others = [hare, nightmare('m2', 'meadow-hare', 'BlossomMeadow', at), nightmare('m3', 'meadow-hare', 'BlossomMeadow', at, { condition: 'fallen' })];
    expect(bodyDots(NO_QUESTS, bodies(others, { hunters: new Set(['m1', 'm3', 'out-of-view']) }), { seen: NO_SEEN_GROUND })).toEqual([
      { space: OUTDOOR_SPACE_ID, at: hare.position, look: 'hunter', says: { title: 'Meadow Hare', lines: ['It is after you.'] }, quests: [] },
    ]);
  });
});

describe('the nightmares a quest asks for', () => {
  const at = { x: 20, z: 20 };

  it('are marked on seen ground while the objective is unmet, with their quest', () => {
    const wisp = nightmare('m1', 'petal-wisp', 'BlossomMeadow', at);
    const dots = bodyDots(log([held('the-first-green', [4])]), bodies([wisp, nightmare('m2', 'meadow-hare', 'BlossomMeadow', at)]));
    expect(dots).toEqual([
      { space: OUTDOOR_SPACE_ID, at: wisp.position, look: 'nightmare', says: { title: 'Petal Wisp', lines: [] }, quests: ['the-first-green'] },
    ]);
    expect(bodyDots(log([held('the-first-green', [5])]), bodies([wisp]))).toEqual([]);
    expect(bodyDots(log([held('the-first-green')]), bodies([wisp]), { seen: seenBut('BlossomMeadow') })).toEqual([]);
    expect(bodyDots(log([held('the-first-green')]), bodies([nightmare('m1', 'petal-wisp', 'BeeFields', at)]))).toEqual([]);
  });

  it('are not marked once driven off', () => {
    const lying = nightmare('m1', 'petal-wisp', 'BlossomMeadow', at, { condition: 'fallen' });
    expect(bodyDots(log([held('the-first-green')]), bodies([lying]))).toEqual([]);
  });

  it('are those whose trophy is gathered and the Dust Rhino to lead, until that is done', () => {
    const quests = (hares: number, led: number): QuestLog => log([held('hares-on-the-road', [hares]), held('show-it-your-back', [led])]);
    const seen = bodies([nightmare('m1', 'meadow-hare', 'BlossomMeadow', at), nightmare('m2', 'dust-rhino', 'Savanna', at)]);
    expect(bodyDots(quests(0, 0), seen).map(({ says, quests: asking }) => [says.title, asking])).toEqual([
      ['Meadow Hare', ['hares-on-the-road']],
      ['Dust Rhino', ['show-it-your-back']],
    ]);
    expect(bodyDots(quests(3, 1), seen)).toEqual([]);
  });

  it("are any nightmare for the Fighters' trial, but no egg, no grub, and no boss's summon", () => {
    const kinds: MonsterKindId[] = ['briar-fox', 'brood-egg', 'brood-grub', ...SUMMONED_KINDS];
    const others = kinds.map((kind) => nightmare(kind, kind, 'EarlySummer', at));
    expect(titles(bodyDots(log([held('fighter-trial')]), bodies(others)))).toEqual(['Briar Fox']);
    expect(titles(bodyDots(log([held('before-they-hatch')]), bodies(others)))).toEqual(['Brood Egg']);
  });

  it('are a named elite by its own name, and no other of its kind', () => {
    const others = [
      nightmare('m1', 'scythe-cricket', 'PoppyMeadow', at, { named: 'old-rasp', rank: 'elite' }),
      nightmare('m2', 'scythe-cricket', 'PoppyMeadow', at),
    ];
    expect(titles(bodyDots(log([held('the-loudest-cricket')]), bodies(others)))).toEqual(['Old Rasp']);
  });

  it('are marked in the room the player stands in, and say their quest while one hunts the player', () => {
    const guard = clientEntity({ id: 'm1', kind: 'monster', name: 'Pride Guard', position: { x: 4, z: 4 } });
    const quests = log([held('the-young-males')]);
    expect(bodyDots(quests, bodies([guard]), { spaceId: 'GnawedHall', seen: NO_SEEN_GROUND })).toMatchObject([
      { space: 'GnawedHall', look: 'nightmare', quests: ['the-young-males'] },
    ]);
    expect(bodyDots(quests, bodies([guard], { hunters: new Set(['m1']) }), { spaceId: 'GnawedHall' })).toMatchObject([
      { look: 'hunter', quests: ['the-young-males'] },
    ]);
  });
});

describe('the carriers marked', () => {
  const pinAt = (marks: QuestMarks, at: Point) => marks.pins.filter((pin) => distance(pin.at, at) < 0.01);
  const verna = sectorNamed('BlossomMeadow').npcs.find(({ id }) => id === 'verna')!;
  const vernaAt = placeOf('BlossomMeadow', verna);

  it('have an offer, or a quest to turn in, on seen ground alone', () => {
    expect(pinAt(marksOf(NO_QUESTS), vernaAt)).toEqual([
      {
        space: OUTDOOR_SPACE_ID,
        at: vernaAt,
        marker: 'offer',
        says: { title: 'The First Green', lines: ['Verna has a quest for you.'] },
        quests: ['the-first-green'],
      },
    ]);
    expect(pinAt(marksOf(NO_QUESTS, { seen: NO_SEEN_GROUND }), vernaAt)).toEqual([]);
    expect(pinAt(marksOf(onlyHeld(held('the-first-green', [5]))), vernaAt)).toMatchObject([
      { marker: 'turnIn', says: { title: 'The First Green', lines: ['Return to Verna.'] }, quests: ['the-first-green'] },
    ]);
  });

  it('are not marked for a quest still under way, and are for one that asks only to speak to them', () => {
    expect(marksOf(onlyHeld(held('the-first-green', [4]))).pins).toEqual([]);
    expect(pinAt(marksOf(onlyHeld(held('east-of-the-gate'))), vernaAt)).toMatchObject([
      { marker: 'turnIn', says: { title: 'East of the Gate', lines: ['Find Verna in the Blossom Meadow: 0/1'] } },
    ]);
  });

  it('are marked at the door of their room, once for all in it, and in the room while the player is there', () => {
    const quests = onlyHeld(held('newcomer-errand', [1, 1, 1, 1, 1]));
    const door = outdoorDoorOf('EdariaLibrary')!;
    expect(marksOf(quests).pins).toEqual([
      {
        space: OUTDOOR_SPACE_ID,
        at: door.at,
        marker: 'turnIn',
        says: { title: "A Newcomer's Errand", lines: ['Return to Libus.'] },
        quests: ['newcomer-errand'],
      },
    ]);
    const inside = marksOf(quests, { spaceId: 'EdariaLibrary' }).pins;
    expect(inside.map(({ space }) => space).sort()).toEqual(['EdariaLibrary', OUTDOOR_SPACE_ID]);
    const libus = sectorNamed('EdariaLibrary').npcs.find(({ id }) => id === 'libus')!;
    expect(inside.find(({ space }) => space === 'EdariaLibrary')!.at).toEqual({ x: libus.x, z: libus.z });
  });

  it('are marked for the bounties of the day, each saying what it asks', () => {
    const bounty = (land: string, kind: Bounty['monsterKind'], count: number): Bounty => ({
      day: 5,
      land,
      monsterKind: kind,
      objective: 'driveOff',
      count,
      reward: { coins: 10 },
    });
    const bounties = [bounty('EdariaArena', 'ghost', 2), bounty('BlossomMeadow', 'petal-wisp', 6)];
    const none = { done: QUEST_IDS, bounties };
    const board = placedFixtures(sectorNamed('EdariaSquare')).find(({ fixture }) => fixture.service === 'bountyBoard')!;
    expect(pinAt(marksOf(log([], none)), board.position)).toMatchObject([
      {
        marker: 'bountyOffer',
        says: { title: 'Bounty: Arena', lines: ['Drive off 2 Ghosts.', { text: 'Bounty: Blossom Meadow', caption: true }, 'Drive off 6 Petal Wisps.'] },
      },
    ]);
    const done: ActiveQuest = { questId: bountyIdOf(bounties[1]!), progress: [6], definition: bounties[1]! };
    expect(pinAt(marksOf(log([done], none)), vernaAt)).toMatchObject([
      { marker: 'bountyTurnIn', says: { title: 'Bounty: Blossom Meadow', lines: ['Turn the bounty in to Verna.'] }, quests: [done.questId] },
    ]);
  });
});

describe('the areas a quest held leads to', () => {
  it('are the spawns of the nightmares to drive off, each saying the line as the tracker does', () => {
    const spawns = sectorNamed('BlossomMeadow').monsterSpawns.filter(({ kind }) => kind === 'petal-wisp');
    const { areas } = marksOf(onlyHeld(held('the-first-green', [2])));
    expect(areas).toHaveLength(spawns.length);
    for (const [index, spawn] of spawns.entries()) {
      const { x, z, width, depth } = spawnArea(sectorNamed('BlossomMeadow'), spawn);
      const area = areas[index]!;
      expect(area.at).toEqual({ x: x + width / 2, z: z + depth / 2 });
      expect(area.radius).toBeGreaterThan(Math.max(width, depth) / 2);
      expect(area.says).toEqual({ title: 'The First Green', lines: ['Drive off 5 Petal Wisps in the Blossom Meadow: 2/5'] });
      expect(area.quests).toEqual(['the-first-green']);
    }
    expect(marksOf(onlyHeld(held('the-first-green', [5]))).areas).toEqual([]);
  });

  it('are listed once any of their own land under them is seen, and never for a land not seen', () => {
    const quests = onlyHeld(held('the-first-green'));
    const { areas } = marksOf(quests);
    const [first] = areas;
    const edge = { x: first!.at.x - first!.radius - 7, z: first!.at.z };
    const touched = marksOf(quests, { seen: reveal(NO_SEEN_GROUND, committedSectors(), edge).seen }).areas;
    expect(touched).toContainEqual(first);
    expect(touched.length).toBeLessThan(areas.length);
    expect(marksOf(quests, { seen: seenBut('BlossomMeadow') }).areas).toEqual([]);
  });

  it("are the masters' halls at their doors from outside, and inside a hall its master too", () => {
    const quests = onlyHeld(held('newcomer-errand', [1, 1, 0, 0, 1]));
    const doors = ['EdariaFighterHall', 'EdariaHealerHall'].map((room) => outdoorDoorOf(room)!.at);
    const outside = marksOf(quests, { seen: NO_SEEN_GROUND }).areas;
    expect(outside.map(({ space, at }) => [space, at])).toEqual(doors.map((at) => [OUTDOOR_SPACE_ID, at]));
    expect(outside[0]!.says).toEqual({ title: "A Newcomer's Errand", lines: ['Meet Pugnax and Sana in their halls: 0/2'] });
    const inside = marksOf(quests, { spaceId: 'EdariaFighterHall' }).areas;
    const pugnax = sectorNamed('EdariaFighterHall').npcs.find(({ id }) => id === 'pugnax')!;
    expect(inside.filter(({ space }) => space !== OUTDOOR_SPACE_ID).map(({ space, at }) => [space, at])).toEqual([
      ['EdariaFighterHall', { x: pugnax.x, z: pugnax.z }],
    ]);
    expect(inside.filter(({ space }) => space === OUTDOOR_SPACE_ID)).toEqual(outside);
  });

  it("are a place in the Gnawed Hall at the hall's door from outside, and only while that door is seen", () => {
    const quests = onlyHeld(held('barefoot-past-the-pride'));
    expect(marksOf(quests).areas).toMatchObject([{ space: OUTDOOR_SPACE_ID, at: outdoorDoorOf('GnawedHall')!.at }]);
    expect(marksOf(quests, { seen: seenBut('LionDen') }).areas).toEqual([]);
    expect(marksOf(quests, { spaceId: 'GnawedHall', seen: seenBut('LionDen') }).areas).toMatchObject([
      { space: 'GnawedHall', at: { x: 4.2, z: 4.6 }, radius: 1.5 },
    ]);
  });

  it('are one at a door several quests share, naming each with its line', () => {
    const { areas } = marksOf(onlyHeld(held('the-queen-in-the-comb'), held('comb-by-comb', [3])));
    expect(areas).toMatchObject([
      {
        space: OUTDOOR_SPACE_ID,
        at: outdoorDoorOf('HiveCombs')!.at,
        says: {
          title: 'The Queen in the Comb',
          lines: [
            "Drive off the Hive Queen in the Queen's Cell: 0/1",
            "Bring back the Queen's Crown: 0/1",
            { text: 'Comb by Comb', caption: true },
            'Drive off 8 Comb Drones in the Hive Combs: 3/8',
          ],
        },
        quests: ['the-queen-in-the-comb', 'comb-by-comb'],
      },
    ]);
  });

  it('are the pen to lead a Dust Rhino into, the tree to stand under, and the oak to find', () => {
    const quests = onlyHeld(held('show-it-your-back'), held('still-as-the-tree', [7]), held('the-hay-that-hums'));
    expect(marksOf(quests).areas.map(({ at, radius, says }) => [says.lines, at, radius])).toEqual([
      [['Lead a Dust Rhino into the thorn pen and run out again: 0/1'], placeOf('Savanna', { x: 29.2, z: 26.4 }), 2.6],
      [['Stand under the great baobab for 20 seconds: 7/20'], placeOf('Savanna', { x: 14.8, z: 18.7 }), 1.4],
      [['Stand at the hollow oak in Early Summer: 0/1'], placeOf('EarlySummer', { x: 18.5, z: 12.8 }), 3],
    ]);
  });

  it('are the smudge pots still to be lit', () => {
    const pots = sectorNamed('EarlySummer').things.filter(({ group }) => group === 'smudge-pots');
    const unlit = marksOf(onlyHeld(held('smoke-for-the-swarm'))).areas;
    expect(unlit).toHaveLength(pots.length);
    const left = marksOf(onlyHeld(held('smoke-for-the-swarm', [1], [`thing:EarlySummer/${pots[0]!.id}`]))).areas;
    expect(left.map(({ at }) => at)).toEqual(unlit.slice(1).map(({ at }) => at));
    expect(left[0]!.says.lines).toEqual(['Light the 3 smudge pots around the hollow oak: 1/3']);
  });

  it('are the bell to wait at only once it has rung, since the wait counts from then', () => {
    const areas = (progress: number[]) => marksOf(onlyHeld(held('somebody-rings-back', progress))).areas.map(({ says, radius }) => [says.lines, radius]);
    expect(areas([0, 0])).toEqual([[['Ring the ferry bell: 0/1'], 1.5]]);
    expect(areas([1, 0])).toEqual([[['Wait at the bell for 20 seconds: 0/20'], 2]]);
    expect(areas([1, 20])).toEqual([]);
  });

  it("are a named elite's own spawn, and none for a drive-off any nightmare counts toward or for health to mend", () => {
    const den = sectorNamed('PoppyMeadow').monsterSpawns.find(({ named }) => named === 'old-rasp')!;
    const { x, z, width, depth } = spawnArea(sectorNamed('PoppyMeadow'), den);
    expect(marksOf(onlyHeld(held('the-loudest-cricket'))).areas.map(({ at }) => at)).toEqual([{ x: x + width / 2, z: z + depth / 2 }]);
    expect(marksOf(onlyHeld(held('fighter-trial'), held('follow-through-task'), held('drawing-back-task'))).areas).toEqual([]);
  });

  it('cover every objective of the committed quests that has somewhere to go', () => {
    const placeless: QuestId[] = ['fighter-trial', 'healer-trial', 'mystic-trial', 'follow-through-task', 'drawing-back-task'];
    const unmarked = QUEST_IDS.flatMap((questId) => {
      const { objectives } = quest(questId);
      const openAlone = (open: number): number[] => objectives.map((objective, index) => (index === open ? 0 : objectiveGoal(objective)));
      return objectives.flatMap((_, open) => (marksOf(onlyHeld(held(questId, openAlone(open)))).areas.length === 0 ? [questId] : []));
    });
    expect([...new Set(unmarked)]).toEqual(placeless);
  });
});

describe("a trial's places", () => {
  it('are nowhere in what is marked, on ground all seen and from inside every room, until its turn-in', () => {
    const trials = QUEST_IDS.filter((questId) => trialRole(questId) !== undefined);
    const spaces = [...new Set(committedSectors().map(spaceIdOf))];
    const told = trials.flatMap((questId) =>
      spaces.flatMap((spaceId) => {
        const { pins, areas } = marksOf(onlyHeld(held(questId)), { spaceId });
        return [...pins, ...areas].map(({ space, at }) => ({ questId, spaceId, space, at }));
      }),
    );
    expect(told).toEqual([]);
  });

  it("are not told by one found, and lead to Tacita at her tower's door once all are", () => {
    expect(marksOf(onlyHeld(held('mystic-trial', [1, 1, 0])))).toMatchObject({ pins: [], areas: [] });
    const { pins, areas } = marksOf(onlyHeld(held('mystic-trial', [1, 1, 1])));
    expect(areas).toEqual([]);
    expect(pins).toMatchObject([
      { marker: 'turnIn', at: outdoorDoorOf('EdariaMysticTower')!.at, says: { title: "The Mystics' Trial", lines: ['Return to Tacita.'] } },
    ]);
  });
});

describe('what a map may say', () => {
  it('marks nothing outdoors off the seen ground for any quest offered or held', () => {
    const seen = reveal(NO_SEEN_GROUND, committedSectors(), { x: 60, z: 20 }).seen;
    const seenMiddles = committedSectors().flatMap((land) => {
      const { columns, rows } = seenGrid(land);
      const { x, z } = sectorOrigin(land);
      return Array.from({ length: columns * rows }, (_, cell) => ({
        x: x + ((cell % columns) + 0.5) * SEEN_CELL_METERS,
        z: z + (Math.floor(cell / columns) + 0.5) * SEEN_CELL_METERS,
      })).filter((middle) => isSeen(seen, land, middle));
    });
    const onSeen = (at: Point, reach: number): boolean => seenMiddles.some((middle) => distance(middle, at) <= reach + SEEN_CELL_METERS * Math.SQRT1_2);
    const logs = [NO_QUESTS, ...QUEST_IDS.map((questId) => onlyHeld(held(questId))), ...QUEST_IDS.map((questId) => log([], { done: [questId] }))];
    const astray = logs.flatMap((quests) => {
      const { pins, areas } = marksOf(quests, { seen });
      return [...pins.map((pin) => ({ ...pin, radius: 0 })), ...areas].filter(({ at, radius }) => !onSeen(at, radius));
    });
    expect(astray).toEqual([]);
  });

  it('names no level in any tip', () => {
    const levelled = committedSectors().flatMap(({ name, monsterSpawns }) =>
      monsterSpawns.map((spawn) => nightmare(`${name}/${spawn.id}`, spawn.kind, name, { x: 5, z: 5 }, { level: 87, named: spawn.named })),
    );
    const everyone = bodies(levelled, { hunters: new Set(levelled.map(({ id }) => id)) });
    const { pins, areas } = marksOf(log(QUEST_IDS.map((questId) => held(questId))));
    const said = JSON.stringify([...bodyDots(NO_QUESTS, everyone), ...pins, ...areas].map(({ says }) => says));
    expect(said).not.toMatch(/\blevel\b|87/i);
  });
});
