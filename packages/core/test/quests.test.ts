import { ROLES, SERVICES, SOMNIO_PROTOCOL_CONSTANTS } from '@somnio/protocol';
import type { QuestShareOutcome } from '@somnio/protocol';
import { describe, expect, it } from 'vitest';
import { NO_PROGRESSION, TRIAL_QUESTS } from '../src/progression.ts';
import type { Progression } from '../src/progression.ts';
import {
  NO_QUESTS,
  QUEST_IDS,
  advancedQuests,
  carrierMark,
  collectsTrophy,
  drivesOff,
  forbidsStriking,
  leadsAsked,
  markerFor,
  mayAccept,
  mayShare,
  neededQuests,
  objectiveGoal,
  objectiveLines,
  quest,
  questComplete,
  questsMessage,
  questsOf,
  reachedAt,
  shareOutcomeFor,
  trialRole,
  trophyLabelKey,
  turnInFor,
  turnInGrant,
  visiting,
  withAccepted,
  withAcceptedBounty,
  withBoardDay,
  withFall,
  withTurnedIn,
  withoutQuest,
  ledTo,
} from '../src/quests.ts';
import type { CarrierMark, QuestCarrier, QuestId, QuestLog, QuestObjective, SharedQuest } from '../src/quests.ts';
import { bountyIdOf } from '../src/bounties.ts';
import type { Bounty } from '../src/bounties.ts';
import { buildSpaceCollision, canStand, npcBodies, npcsInWalk } from '../src/collision.ts';
import { rectContains } from '../src/geometry.ts';
import { LAND_TABLE, keeperOf } from '../src/lands.ts';
import { bundledModelRegistry } from '../src/modelRegistry.ts';
import { isEggKindId, monsterKind } from '../src/monsterKinds.ts';
import { fixtureCarrierId, npcEntityId, sectorPointInSpace, sectorRect } from '../src/sector.ts';
import { OUTDOOR_SPACE_ID } from '../src/world.ts';
import { PEOPLES } from '../src/people.ts';
import { NOBODY } from './support/questReader.ts';
import { loadSectorFixtures } from './support/sectorFixture.ts';
import { QUESTS_BEFORE, QUESTS_SINCE, SPRING_BUILT } from './support/committedQuests.ts';
import { outdoorSector } from './support/worldFixture.ts';

function ofRole(role: Progression['role']): typeof NOBODY {
  return { ...NOBODY, role };
}

function holding(...active: [QuestId, number[]][]): QuestLog {
  return { active: active.map(([questId, progress]) => ({ questId, progress })), done: [], bounties: [] };
}

describe('the quest table', () => {
  it("gives each role's trial to no need", () => {
    for (const role of ROLES) {
      expect([trialRole(TRIAL_QUESTS[role]), quest(TRIAL_QUESTS[role]).needs]).toEqual([role, undefined]);
    }
  });

  it('gives and takes back every quest at a committed carrier or a service', () => {
    const carriers = new Set<string>([
      ...SERVICES,
      ...loadSectorFixtures().flatMap((sector) => [
        ...sector.npcs.map((npc) => npcEntityId(sector.name, npc.id)),
        ...sector.fixtures.map((fixture) => fixtureCarrierId(sector.name, fixture.id)),
      ]),
    ]);
    for (const questId of QUEST_IDS)
      expect(
        [quest(questId).giver, quest(questId).turnIn].filter((named) => !carriers.has(named)),
        questId,
      ).toEqual([]);
  });

  it('fits every quest in a `quests` frame', () => {
    expect(QUEST_IDS.length).toBeLessThanOrEqual(SOMNIO_PROTOCOL_CONSTANTS.maxDoneQuests);
    for (const questId of QUEST_IDS) expect(quest(questId).objectives.length).toBeLessThanOrEqual(SOMNIO_PROTOCOL_CONSTANTS.maxQuestObjectives);
  });

  it("keeps Libus's errand at the five objectives the stored errands were migrated to", () => {
    expect(quest('newcomer-errand').objectives.length).toBe(5);
  });

  /**
   * Progress counts by an objective's place in the quest. So one more or less refuses the login of whoever holds it,
   * another order, kind, or name credits the wrong deed, and a higher goal opens a finished objective again.
   */
  it('asks of whoever holds a committed quest what it always asked, in the same order, and never more of it', () => {
    const asked = (objective: QuestObjective): string => {
      switch (objective.kind) {
        case 'driveOff': {
          const named = objective.named ?? objective.monsterKind ?? 'any';
          return `driveOff ${objective.sector === undefined ? named : `${objective.sector}/${named}`}`;
        }
        case 'collect':
          return `collect ${objective.monsterKind}`;
        case 'lead':
          return `lead ${objective.sector}/${objective.monsterKind}`;
        case 'handle':
          return `handle ${objective.sector}/${objective.things}`;
        case 'visit':
          return `visit ${objective.carrier}`;
        case 'reach':
        case 'stay':
          return `${objective.kind} ${objective.sector}`;
        case 'mend':
          return 'mend any';
      }
    };
    const pinned = { ...QUESTS_BEFORE, ...QUESTS_SINCE };
    expect(QUEST_IDS.toSorted()).toEqual(Object.keys(pinned).toSorted());
    const changed = QUEST_IDS.flatMap((questId) => {
      const [now, then] = [quest(questId).objectives, pinned[questId]!];
      const same = now.length === then.length && now.every((objective, index) => then[index]!.startsWith(`${asked(objective)} `));
      return same && now.every((objective, index) => objectiveGoal(objective) <= Number(then[index]!.split(' ').at(-1))) ? [] : [questId];
    });
    expect(changed).toEqual([]);
  });

  /** Spring lies past the east gate, so each of its lands lies east of Edaria's square. */
  it("sends the Healers' and the Mystics' trials into spring's lands alone, each place one a dreamer can stand at inside its land", () => {
    const spring = ['BlossomMeadow', 'Hive', 'BeeFields', 'BlossomWood', 'ThawRivers', 'Orchards', 'TrollVillage', 'OvergrownRuin', 'VersHeart', 'Jungle'];
    const outdoor = loadSectorFixtures().filter((sector) => sector.kind === 'outdoor');
    const square = outdoor.find((sector) => sector.name === 'EdariaSquare')!;
    const byName = new Map(outdoor.map((sector) => [sector.name, sector]));
    for (const name of spring) expect(byName.get(name)!.origin!.x, name).toBeGreaterThanOrEqual(square.origin!.x + square.size.width);

    expect(quest('healer-trial').objectives).toEqual([{ kind: 'reach', sector: 'BeeFields', labelKey: 'Walk to the Bee Fields and come back.' }]);
    const places = quest('mystic-trial').objectives;
    expect(places.map((objective) => (objective.kind === 'reach' ? objective.sector : undefined))).toEqual(['BlossomMeadow', 'BeeFields', 'BlossomWood']);
    const space = { id: OUTDOOR_SPACE_ID, sectors: outdoor };
    const collision = buildSpaceCollision(space, bundledModelRegistry());
    for (const objective of places) {
      if (objective.kind !== 'reach' || objective.place === undefined) throw new Error('the Mystic trial is no longer a round of places');
      const land = byName.get(objective.sector)!;
      const center = sectorPointInSpace(land, objective.place);
      expect(
        [spring.includes(land.name), objective.place.radius, rectContains(sectorRect(land), center), canStand(collision, center, npcsInWalk(space))],
        land.name,
      ).toEqual([true, 3, true, true]);
    }
  });

  it("counts toward the Fighters' trial a nightmare of any kind driven off anywhere", () => {
    expect(quest('fighter-trial').objectives).toEqual([{ kind: 'driveOff', count: 1, labelKey: 'Drive off a nightmare.' }]);
  });

  it("sends a dreamer who finished Libus's errand east of the gate to Verna, a hand-off that pays coins alone", () => {
    expect(quest('east-of-the-gate')).toEqual({
      labelKey: 'East of the Gate',
      giver: 'npc:EdariaLibrary/libus',
      turnIn: 'npc:BlossomMeadow/verna',
      needs: { quest: 'newcomer-errand' },
      objectives: [{ kind: 'visit', carrier: 'npc:BlossomMeadow/verna', labelKey: 'Find Verna in the Blossom Meadow.' }],
      reward: { coins: 10 },
    });
  });

  it("threads Libus's errand through spring to Ver, each quest given where the one before is turned in, or needing it", () => {
    const thread: QuestId[] = [
      'newcomer-errand',
      'east-of-the-gate',
      'the-first-green',
      'a-word-to-the-orchards',
      'the-swollen-comb',
      'the-queen-in-the-comb',
      'what-the-thaw-carries',
      'the-strangled-town',
      'into-the-bloom',
      'soothing-ver',
    ];
    for (const [index, questId] of thread.entries()) {
      if (index === 0) continue;
      const before = thread[index - 1]!;
      expect(quest(questId).giver === quest(before).turnIn || neededQuests(quest(questId).needs ?? {}).includes(before), questId).toBe(true);
    }
  });

  it('threads Soothing Ver through summer to Aestas, each quest given where the one before is turned in, or needing it', () => {
    const thread: QuestId[] = [
      'soothing-ver',
      'the-warmth-goes-south',
      'south-of-the-gate',
      'the-red-sleep',
      'show-it-your-back',
      'the-lion-who-ate-the-sun',
      'an-old-collar',
      'open-the-sluices',
      'salt-and-silence',
      'what-the-salt-keeps',
      'the-last-lamp',
      'the-song-below',
      'light-for-the-shore',
      'where-the-tide-stopped',
      'the-last-dry-path',
      'soothing-aestas',
    ];
    for (const [index, questId] of thread.entries()) {
      if (index === 0) continue;
      const before = thread[index - 1]!;
      expect(quest(questId).giver === quest(before).turnIn || neededQuests(quest(questId).needs ?? {}).includes(before), questId).toBe(true);
    }
    expect(quest('the-red-sleep').needs, 'whoever walks out of the south gate first finds it waiting').toBeUndefined();
    expect(
      [...neededBefore('soothing-aestas')].filter((questId) => !thread.includes(questId)),
      'side quests on the way to the Heart',
    ).toEqual([]);
  });

  /** A fall takes back only what was done, so a load lost on the way has to be taken up again where it was given. */
  it('has a dreamer who carries something without a fall take it up first, at whom they take the quest on', () => {
    const carried = QUEST_IDS.filter((questId) => quest(questId).withoutFalling === true && quest(questId).turnIn !== quest(questId).giver);
    expect(carried).toEqual([
      'last-years-honey',
      'a-snowball-for-lentus',
      'supper-for-custos',
      'bread-before-dark',
      'water-for-the-road',
      'light-for-the-shore',
    ]);
    for (const questId of carried) {
      const { giver, turnIn } = quest(questId);
      const taken = advancedQuests(withAccepted(NO_QUESTS, questId), visiting(giver));
      expect(taken.active[0]!.progress, questId).toEqual([1, 0]);
      const fallen = withFall(taken);
      expect(turnInFor(questId, advancedQuests(fallen, visiting(turnIn)), NO_PROGRESSION), questId).toBeUndefined();
      expect(turnInFor(questId, advancedQuests(taken, visiting(turnIn)), NO_PROGRESSION), questId).toBeDefined();
    }
  });

  it('asks for no place without a point in it that a dreamer can stand at inside its land', () => {
    const sectors = loadSectorFixtures();
    const outdoors = { id: OUTDOOR_SPACE_ID, sectors: sectors.filter((sector) => sector.kind === 'outdoor') };
    const registry = bundledModelRegistry();
    const outdoorCollision = buildSpaceCollision(outdoors, registry);
    for (const questId of QUEST_IDS) {
      for (const objective of quest(questId).objectives) {
        if ((objective.kind !== 'reach' && objective.kind !== 'stay') || objective.place === undefined) continue;
        const { place } = objective;
        const land = sectors.find((sector) => sector.name === objective.sector)!;
        const space = land.kind === 'outdoor' ? outdoors : { id: land.name, sectors: [land] };
        const collision = land.kind === 'outdoor' ? outdoorCollision : buildSpaceCollision(space, registry);
        const steps = [-0.7, -0.35, 0, 0.35, 0.7].map((share) => share * place.radius);
        const stands = steps.some((x) =>
          steps.some((z) => {
            const point = sectorPointInSpace(land, { x: place.x + x, z: place.z + z });
            return rectContains(sectorRect(land), point) && canStand(collision, point, npcsInWalk(space));
          }),
        );
        expect(stands, `${questId} at (${place.x}, ${place.z}) of ${land.name}`).toBe(true);
      }
    }
  });

  it('has a nightmare led only to a place its body fits, at the middle and in the bed it has there', () => {
    const sectors = loadSectorFixtures();
    const registry = bundledModelRegistry();
    const led = QUEST_IDS.flatMap((questId) =>
      quest(questId).objectives.flatMap((objective) => (objective.kind === 'lead' ? [{ questId, ...objective }] : [])),
    );
    const blocked = led.filter(({ monsterKind: kind, sector, place, bed = place }) => {
      const land = sectors.find(({ name }) => name === sector)!;
      const space = { id: land.name, sectors: [land] };
      const collision = buildSpaceCollision(space, registry);
      return ![place, bed].every((at) => canStand(collision, sectorPointInSpace(land, at), npcBodies(space), monsterKind(kind).radius));
    });
    expect(blocked.map(({ questId }) => questId)).toEqual([]);
    expect(led.map(({ questId }) => questId)).toEqual(['bring-him-to-bed', 'show-it-your-back']);
  });

  it.each(['bring-him-to-bed', 'show-it-your-back'] as const)('has %s count once its nightmare is in the place and whoever led it 0.4 m past it', (questId) => {
    const clear = 0.4;
    const objective = quest(questId).objectives[0]!;
    if (objective.kind !== 'lead') throw new Error('nothing is led there');
    const { place, monsterKind: kind } = objective;
    const land = loadSectorFixtures().find(({ name }) => name === objective.sector)!;
    const south = (meters: number) => sectorPointInSpace(land, { x: place.x, z: place.z + meters });
    const counts = (led: number, point: number): boolean => ledTo(objective, kind, land, south(led), south(point));
    expect(counts(place.radius - 0.01, place.radius + clear + 0.01)).toBe(true);
    expect(counts(place.radius - 0.01, place.radius + clear - 0.01)).toBe(false);
    expect(counts(place.radius + 0.01, place.radius + clear + 0.01)).toBe(false);
  });

  it('leaves out a Moss Troll led past beside the walls of his bed', () => {
    const objective = quest('bring-him-to-bed').objectives[0]!;
    const land = loadSectorFixtures().find(({ name }) => name === 'TrollVillage')!;
    const at = (x: number, z: number) => sectorPointInSpace(land, { x, z });
    const { radius } = monsterKind('moss-troll');
    const walls = { west: 35.875 - radius, east: 38.514 + radius };
    const counted = Object.entries(walls).flatMap(([wall, x]) =>
      Array.from({ length: 27 }, (_, step) => 35.4 + step / 10)
        .filter((z) => ledTo(objective, 'moss-troll', land, at(x, z), at(x, z + 1.2)) || ledTo(objective, 'moss-troll', land, at(x, z), at(x, z - 1.2)))
        .map((z) => [wall, z]),
    );
    expect(counted).toEqual([]);
    expect(ledTo(objective, 'moss-troll', land, at(37.2, 36.7), at(38, 39))).toBe(true);
  });

  /**
   * A dreamer of the people, holding the role or none, takes on every quest they may, turns each in,
   * and goes on until nothing more opens, from the quests turned in `before`.
   */
  function playedThrough(people: (typeof PEOPLES)[number], role: Progression['role'], before: readonly QuestId[] = []): QuestId[] {
    const done = [...before];
    for (;;) {
      const open = QUEST_IDS.filter((questId) => mayAccept(questId, { ...NO_QUESTS, done }, { ...NOBODY, role, people }));
      if (open.length === 0) return done;
      done.push(...open);
    }
  }

  it("plays through to Ver for a dreamer of every people, the Vigils' own quest for a Vigil alone, and leaves no quest unreachable", () => {
    for (const people of PEOPLES) {
      const played = playedThrough(people, undefined);
      expect([played.includes('soothing-ver'), played.includes('half-remembered')], people).toEqual([true, people === 'vigils']);
    }
    const reached = new Set(PEOPLES.flatMap((people) => [undefined, ...ROLES].flatMap((role) => playedThrough(people, role))));
    expect(QUEST_IDS.filter((questId) => !reached.has(questId))).toEqual([]);
  });

  it('opens every quest that came with a land laid out anew to a dreamer who had finished all there was before', () => {
    const before = Object.keys(QUESTS_BEFORE) as QuestId[];
    const since = PEOPLES.flatMap((people) => [undefined, ...ROLES].flatMap((role) => playedThrough(people, role, before)));
    expect(Object.keys(QUESTS_SINCE).filter((questId) => !since.includes(questId as QuestId))).toEqual([]);
  });

  it.each(SPRING_BUILT)("gives %s seven to nine quests, Ver's Heart three to five, of changing kinds, one of them more than a fight or a walk", (land) => {
    const keeper = keeperOf(land);
    const given = QUEST_IDS.filter((questId) => quest(questId).giver === keeper);
    const [least, most] = land === 'VersHeart' ? [3, 5] : [7, 9];
    expect(given.length).toBeGreaterThanOrEqual(least);
    expect(given.length).toBeLessThanOrEqual(most);
    const objectives = given.flatMap((questId) => quest(questId).objectives);
    expect(objectives.filter((objective) => 'count' in objective && objective.count > 8)).toEqual([]);
    const special = objectives.filter(
      (objective) =>
        ['handle', 'stay', 'lead'].includes(objective.kind) ||
        (objective.kind === 'driveOff' && objective.monsterKind !== undefined && isEggKindId(objective.monsterKind)),
    );
    expect(special.length).toBeGreaterThan(0);
    const first = given.map((questId) => quest(questId).objectives[0]!.kind);
    expect(first.filter((kind, index) => kind === first[index - 1])).toEqual([]);
  });

  /** Every quest a quest needs turned in before it, through each one's own needs. */
  function neededBefore(questId: QuestId): Set<QuestId> {
    const before = new Set<QuestId>();
    for (const needed of neededQuests(quest(questId).needs ?? {})) for (const each of [needed, ...neededBefore(needed)]) before.add(each);
    return before;
  }

  /** The most of the quests a dreamer can have open at once, offered or held: the largest group in which none needs another. */
  function mostOpenAtOnce(questIds: readonly QuestId[]): QuestId[] {
    let most: QuestId[] = [];
    const extend = (open: readonly QuestId[], from: number): void => {
      if (open.length > most.length) most = [...open];
      for (const [index, questId] of questIds.entries()) {
        if (index < from || open.some((other) => neededBefore(other).has(questId) || neededBefore(questId).has(other))) continue;
        extend([...open, questId], index + 1);
      }
    };
    extend([], 0);
    return most;
  }

  /** Whether the quest is brought to the carrier from another, with nothing left to do but arrive. */
  function broughtTo(carrier: string, questId: QuestId): boolean {
    const { giver, turnIn, objectives } = quest(questId);
    return giver !== carrier && turnIn === carrier && objectives.every(({ kind }) => kind === 'visit');
  }

  /** A trial stands in its master's own part of the window, and only one of them can be held. */
  const inAWindow = QUEST_IDS.filter((questId) => trialRole(questId) === undefined);

  it('lets nobody have more than three quests open at one carrier, but for one brought there finished', () => {
    const carriers = new Set(inAWindow.flatMap((questId) => [quest(questId).giver, quest(questId).turnIn]));
    for (const people of PEOPLES) {
      for (const role of [undefined, ...ROLES]) {
        const played = playedThrough(people, role);
        for (const carrier of carriers) {
          const shown = inAWindow.filter((questId) => played.includes(questId) && [quest(questId).giver, quest(questId).turnIn].includes(carrier));
          const toDo = mostOpenAtOnce(shown.filter((questId) => !broughtTo(carrier, questId)));
          expect(toDo.length, `${carrier} has ${toDo.join(', ')} open for ${people}, ${role}`).toBeLessThanOrEqual(3);
          const all = mostOpenAtOnce(shown);
          expect(all.length, `${carrier} shows ${all.join(', ')} to ${people}, ${role}`).toBeLessThanOrEqual(4);
        }
      }
    }
  });

  it('has a quest at every keeper for a dreamer who comes there first', () => {
    const keepers = new Set(Object.values(LAND_TABLE).map(({ keeper }) => keeper));
    const silent = [...keepers].filter((keeper) => !QUEST_IDS.some((questId) => quest(questId).giver === keeper && mayAccept(questId, NO_QUESTS, NOBODY)));
    expect(silent).toEqual([]);
  });

  it('keeps as many ordinary nightmares of a kind as a quest asks for, so nobody waits for one to come back or needs the named one', () => {
    const spawns = loadSectorFixtures().flatMap(({ name, monsterSpawns }) =>
      monsterSpawns.filter((spawn) => spawn.named === undefined).map(({ kind, maxAlive }) => ({ sector: name, kind, maxAlive })),
    );
    const short = QUEST_IDS.flatMap((questId) =>
      quest(questId).objectives.flatMap((objective) => {
        if ((objective.kind !== 'driveOff' && objective.kind !== 'collect') || objective.monsterKind === undefined) return [];
        const sector = objective.kind === 'driveOff' ? objective.sector : undefined;
        const standing = spawns.filter((spawn) => spawn.kind === objective.monsterKind && (sector === undefined || spawn.sector === sector));
        const alive = standing.reduce((sum, { maxAlive }) => sum + maxAlive, 0);
        return alive < objective.count ? [`${questId} asks for ${objective.count} of ${objective.monsterKind}, ${alive} stand`] : [];
      }),
    );
    expect(short).toEqual([]);
  });

  it('keeps and pays a quest held from before it needed another', () => {
    const held: QuestLog = { active: [{ questId: 'the-fattest-rat', progress: [1] }], done: [], bounties: [] };
    expect(mayAccept('the-fattest-rat', NO_QUESTS, NOBODY)).toBe(false);
    expect(questsOf(questsMessage(held))).toEqual(held);
    expect(turnInFor('the-fattest-rat', held, NOBODY)).toEqual(held.active[0]);
    expect(markerFor({ id: quest('the-fattest-rat').turnIn }, held, NOBODY)).toBe('turnIn');
  });

  it('offers Half-Remembered to a Vigil alone once The Empty Chair is turned in, needed by no other quest, each place one a dreamer can stand at inside its land', () => {
    const sent: QuestLog = { active: [], done: ['the-empty-chair'], bounties: [] };
    expect(PEOPLES.filter((people) => mayAccept('half-remembered', sent, { ...NOBODY, people }))).toEqual(['vigils']);
    expect(mayAccept('half-remembered', NO_QUESTS, { ...NOBODY, people: 'vigils' })).toBe(false);
    expect(QUEST_IDS.filter((questId) => neededQuests(quest(questId).needs ?? {}).includes('half-remembered'))).toEqual([]);
    const outdoor = loadSectorFixtures().filter((sector) => sector.kind === 'outdoor');
    const space = { id: OUTDOOR_SPACE_ID, sectors: outdoor };
    const collision = buildSpaceCollision(space, bundledModelRegistry());
    for (const objective of quest('half-remembered').objectives) {
      if (objective.kind !== 'reach' || objective.place === undefined) throw new Error('Half-Remembered is no longer a round of places');
      const land = outdoor.find((sector) => sector.name === objective.sector)!;
      const center = sectorPointInSpace(land, objective.place);
      expect([rectContains(sectorRect(land), center), canStand(collision, center, npcsInWalk(space))], land.name).toEqual([true, true]);
    }
  });

  it('forbids striking under the Healer trial and the three crossings of summer alone', () => {
    expect(QUEST_IDS.filter((questId) => forbidsStriking([{ questId }]))).toEqual([
      'healer-trial',
      'do-not-lie-down',
      'barefoot-past-the-pride',
      'follow-no-water',
    ]);
    expect(forbidsStriking([])).toBe(false);
  });
});

describe('objectives', () => {
  const objective = (fields: object): QuestObjective => ({ labelKey: 'x', ...fields }) as QuestObjective;

  it('are met at their count, at their amount, or once done', () => {
    expect(
      [
        objective({ kind: 'driveOff', count: 3 }),
        objective({ kind: 'collect', monsterKind: 'ghost', count: 4 }),
        objective({ kind: 'mend', amount: 60 }),
        objective({ kind: 'visit', carrier: 'npc:A/b' }),
        objective({ kind: 'reach', sector: 'A' }),
      ].map(objectiveGoal),
    ).toEqual([3, 4, 60, 1, 1]);
  });

  it('count a nightmare driven off only of the kind and in the sector they name, when they name one', () => {
    const any = objective({ kind: 'driveOff', count: 1 });
    const ghostsHere = objective({ kind: 'driveOff', monsterKind: 'ghost', sector: 'Here', count: 1 });
    expect(drivesOff(any, 'skeleton-minion', 'There')).toBe(true);
    expect([drivesOff(ghostsHere, 'ghost', 'Here'), drivesOff(ghostsHere, 'ghost', 'There'), drivesOff(ghostsHere, 'skeleton-minion', 'Here')]).toEqual([
      true,
      false,
      false,
    ]);
    expect(drivesOff(objective({ kind: 'mend', amount: 1 }), 'ghost', 'Here')).toBe(false);
  });

  it("are reached anywhere in their sector, or within their place, measured from the sector's origin", () => {
    const glade = outdoorSector('Glade', { x: 100, z: 0 });
    const anywhere = objective({ kind: 'reach', sector: 'Glade' });
    const spot = objective({ kind: 'reach', sector: 'Glade', place: { x: 5, z: 5, radius: 2 } });
    expect(reachedAt(anywhere, glade, { x: 119, z: 19 })).toBe(true);
    expect([reachedAt(spot, glade, { x: 106.5, z: 5.5 }), reachedAt(spot, glade, { x: 103, z: 3 })]).toEqual([true, false]);
    expect(reachedAt(spot, outdoorSector('Other', { x: 100, z: 0 }), { x: 105, z: 5 })).toBe(false);
  });
});

describe('taking a quest on', () => {
  it.each<[string, QuestId, QuestLog, typeof NOBODY, boolean]>([
    ['a trial with no role', 'fighter-trial', NO_QUESTS, NOBODY, true],
    ['a trial with a role', 'healer-trial', NO_QUESTS, ofRole('fighter'), false],
    ["a trial while another master's is held", 'healer-trial', holding(['fighter-trial', [0]]), NOBODY, false],
    ['a quest already held', 'fighter-trial', holding(['fighter-trial', [0]]), NOBODY, false],
    ['a quest turned in before', 'follow-through-task', { active: [], done: ['follow-through-task'], bounties: [] }, ofRole('fighter'), false],
    ["a master's task to a dreamer of the role, whatever talents they hold", 'follow-through-task', NO_QUESTS, ofRole('fighter'), true],
    ["a master's task to a dreamer of another role", 'drawing-back-task', NO_QUESTS, ofRole('fighter'), false],
    ["the first of the priest's chain, which needs nothing", 'restless-graves', NO_QUESTS, NOBODY, true],
    ['a quest whose needed quest is held, its objectives met', 'cracked-skulls', holding(['restless-graves', [4]]), NOBODY, false],
    ['a quest whose needed quest is turned in', 'cracked-skulls', { active: [], done: ['restless-graves'], bounties: [] }, NOBODY, true],
    ['a quest whose needed quest needs one turned in itself', 'into-the-crypt', { active: [], done: ['restless-graves'], bounties: [] }, NOBODY, false],
    [
      "the last of the priest's chain, once the rest is turned in",
      'into-the-crypt',
      { active: [], done: ['restless-graves', 'cracked-skulls'], bounties: [] },
      NOBODY,
      true,
    ],
  ])('is %s: %s', (_label, questId, log, held, accepted) => {
    expect(mayAccept(questId, log, held)).toBe(accepted);
  });

  it('is refused with the log full', () => {
    const full: QuestLog = {
      active: Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxActiveQuests }, () => ({ questId: 'restless-graves' as const, progress: [0] })),
      done: [],
      bounties: [],
    };
    expect(mayAccept('fighter-trial', full, NOBODY)).toBe(false);
    expect(mayAccept('fighter-trial', { ...full, active: full.active.slice(1) }, NOBODY)).toBe(true);
  });

  it('starts it with nothing done, and giving it up or turning it in takes it out of the log', () => {
    const taken = withAccepted(NO_QUESTS, 'mystic-trial');
    expect(taken).toEqual(holding(['mystic-trial', [0, 0, 0]]));
    expect(withoutQuest(taken, 'mystic-trial')).toEqual(NO_QUESTS);
    expect(withTurnedIn(taken, 'mystic-trial')).toEqual({ active: [], done: ['mystic-trial'], bounties: [] });
  });
});

describe('turning a quest in', () => {
  it('waits on every objective, and refuses a trial to a dreamer who has a role', () => {
    expect(turnInFor('mystic-trial', holding(['mystic-trial', [1, 0, 1]]), NO_PROGRESSION)).toBeUndefined();
    expect(questComplete({ questId: 'mystic-trial', progress: [1, 1, 1] })).toBe(true);
    expect(turnInFor('mystic-trial', holding(['mystic-trial', [1, 1, 1]]), NO_PROGRESSION)).toEqual({ questId: 'mystic-trial', progress: [1, 1, 1] });
    expect(turnInFor('fighter-trial', holding(['fighter-trial', [1]]), NO_PROGRESSION)).toBeDefined();
    expect(turnInFor('fighter-trial', holding(['fighter-trial', [1]]), ofRole('healer'))).toBeUndefined();
    expect(turnInFor('fighter-trial', NO_QUESTS, NO_PROGRESSION)).toBeUndefined();
  });

  it("grants a trial its role, its first talent, and its item, a master's task no talent, and an inventory frame only for coins or an item", () => {
    const bounty: Bounty = { day: 3, land: 'Graveyard', monsterKind: 'skeleton-warrior', objective: 'collect', count: 4, reward: { coins: 120, gear: 3 } };
    expect(turnInGrant({ questId: 'healer-trial', progress: [1] })).toEqual({ role: 'healer', teaches: 'touch', trialItem: 'moonstone', paysInventory: true });
    expect(turnInGrant({ questId: 'mystic-trial', progress: [1, 1, 1] })).toEqual({ role: 'mystic', teaches: 'ward', trialItem: 'wand', paysInventory: true });
    // The Fighters' Trial gives no item and pays nothing, so no `inventory` frame follows it.
    expect(turnInGrant({ questId: 'fighter-trial', progress: [1] })).toEqual({
      role: 'fighter',
      teaches: 'strike',
      trialItem: undefined,
      paysInventory: false,
    });
    expect(turnInGrant({ questId: 'follow-through-task', progress: [3] })).toEqual({
      role: undefined,
      teaches: undefined,
      trialItem: undefined,
      paysInventory: false,
    });
    expect(turnInGrant({ questId: 'newcomer-errand', progress: [1, 1, 1, 1, 1] })).toEqual({
      role: undefined,
      teaches: undefined,
      trialItem: undefined,
      paysInventory: true,
    });
    expect(turnInGrant({ questId: bountyIdOf(bounty), progress: [4], definition: bounty })).toEqual({
      role: undefined,
      teaches: undefined,
      trialItem: undefined,
      paysInventory: true,
    });
  });
});

describe('sharing a quest', () => {
  const bounty: Bounty = { day: 3, land: 'Graveyard', monsterKind: 'skeleton-warrior', objective: 'collect', count: 4, reward: { coins: 120 } };
  const full: QuestLog = {
    active: Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxActiveQuests }, () => ({ questId: 'into-the-crypt' as const, progress: [0] })),
    done: [],
    bounties: [],
  };

  it('is open for any quest held but a trial', () => {
    for (const role of ROLES) expect(mayShare(TRIAL_QUESTS[role]), role).toBe(false);
    expect([mayShare('restless-graves'), mayShare('follow-through-task'), mayShare(bountyIdOf(bounty))]).toEqual([true, true, true]);
  });

  /** A dreamer's own bounties of the day, and a log holding or having turned in every one of them. */
  const own = (['NorthWood', 'EdariaArena', 'WestMeadow'] as const).map((land): Bounty => ({ ...bounty, land }));
  const allTaken: QuestLog = { ...withAcceptedBounty(withAcceptedBounty({ ...NO_QUESTS, bounties: own }, own[0]!), own[1]!), done: [bountyIdOf(own[2]!)] };

  const shared: SharedQuest = { questId: bountyIdOf(bounty), definition: bounty };

  it.each<[string, SharedQuest, QuestLog, QuestShareOutcome | undefined]>([
    ['takes a quest they may take on', { questId: 'restless-graves' }, NO_QUESTS, undefined],
    ['holds it', { questId: 'restless-graves' }, holding(['restless-graves', [0]]), 'holds'],
    ['holds it in a full log', { questId: 'into-the-crypt' }, full, 'holds'],
    ['turned it in before', { questId: 'restless-graves' }, { active: [], done: ['restless-graves'], bounties: [] }, 'done'],
    ['has a full log', { questId: 'restless-graves' }, full, 'logFull'],
    ['has not met its needs', { questId: 'cracked-skulls' }, NO_QUESTS, 'cannotYet'],
    ['takes a bounty with one of their own left', shared, { ...NO_QUESTS, bounties: own.slice(0, 1) }, undefined],
    ['holds or turned in each of their own', shared, allTaken, 'bountiesTaken'],
    ['holds the bounty', shared, withAcceptedBounty(NO_QUESTS, bounty), 'holds'],
    ['turned the bounty in before', shared, { active: [], done: [bountyIdOf(bounty)], bounties: [] }, 'done'],
  ])('answers a dreamer who %s', (_label, offered, log, outcome) => {
    expect(shareOutcomeFor(offered, log, NOBODY)).toBe(outcome);
  });
});

describe('progress', () => {
  it('moves each objective of each quest held within its goal, and leaves the log as it was when nothing moved', () => {
    const log = holding(['mystic-trial', [1, 0, 0]], ['drawing-back-task', [50]]);
    const next = advancedQuests(log, (objective, progress) => (objective.kind === 'mend' ? progress + 30 : progress + 5));
    expect(next.active).toEqual([
      { questId: 'mystic-trial', progress: [1, 1, 1] },
      { questId: 'drawing-back-task', progress: [60] },
    ]);
    expect(advancedQuests(log, (_objective, progress) => progress)).toBe(log);
    expect(advancedQuests(log, () => -1).active.map((held) => held.progress)).toEqual([[0, 0, 0], [0]]);
  });

  it('counts nothing toward an objective of a quest in order before those ahead of it are met', () => {
    const progress = (from: number[]) => advancedQuests(holding(['somebody-rings-back', from]), (_objective, done) => done + 1).active[0]!.progress;
    expect([progress([0, 0]), progress([1, 0])]).toEqual([
      [1, 0],
      [1, 1],
    ]);
  });

  it('collects a trophy only while a held quest still lacks some of its kind', () => {
    expect(collectsTrophy(holding(['cracked-skulls', [2]]), 'skeleton-warrior')).toBe(true);
    expect(collectsTrophy(holding(['cracked-skulls', [2]]), 'skeleton-minion')).toBe(false);
    expect(collectsTrophy(holding(['cracked-skulls', [3]]), 'skeleton-warrior')).toBe(false);
    expect(collectsTrophy(NO_QUESTS, 'skeleton-warrior')).toBe(false);
  });

  it('collects a trophy and leads a nightmare for a quest in order only once the objectives before that are met', () => {
    const { objectives } = quest('the-swollen-comb');
    const goal = objectiveGoal(objectives[0]!);
    const [lead] = quest('show-it-your-back').objectives;
    const inOrder = (first: number): QuestLog => holding(['the-swollen-comb', [first, 0]]);
    try {
      Object.assign(quest('the-swollen-comb'), { inOrder: true });
      expect([0, goal].map((first) => collectsTrophy(inOrder(first), 'wax-golem'))).toEqual([false, true]);
      quest('the-swollen-comb').objectives = [objectives[0]!, lead!];
      expect([0, goal].map((first) => leadsAsked(inOrder(first)))).toEqual([[], ['dust-rhino']]);
    } finally {
      quest('the-swollen-comb').objectives = objectives;
      delete quest('the-swollen-comb').inOrder;
    }
  });

  it('asks for no nightmare a quest has had led where it wants it', () => {
    expect([0, 1].map((led) => leadsAsked(holding(['show-it-your-back', [led]])))).toEqual([['dust-rhino'], []]);
  });

  it("names each kind's trophy, and none of a kind this build does not know", () => {
    expect([trophyLabelKey('skeleton-warrior'), trophyLabelKey('dragon'), trophyLabelKey('toString')]).toEqual(['Cracked Skull', undefined, undefined]);
  });
});

describe('the quests frame', () => {
  it('carries the log and reads it back without a quest this build does not know', () => {
    const log: QuestLog = { active: [{ questId: 'mystic-trial', progress: [1, 0, 1] }], done: ['fighter-trial'], bounties: [] };
    expect(questsOf(questsMessage(log))).toEqual(log);
    expect(questsOf({ active: [{ questId: 'bounty-hunt', progress: [0] }], done: ['bounty-hunt', 'fighter-trial'], bounties: [] })).toEqual({
      active: [],
      done: ['fighter-trial'],
      bounties: [],
    });
  });
});

describe("the board's day", () => {
  const today: Bounty = { day: 3, land: 'Graveyard', monsterKind: 'skeleton-warrior', objective: 'collect', count: 4, reward: { coins: 120 } };
  const yesterday: Bounty = { ...today, day: 2 };

  const dreamer = { id: 'ada', level: 1 };

  it('drops the bounties of every other day, held, turned in, or left, and counts the held ones that ran out', () => {
    const log: QuestLog = {
      active: [
        { questId: 'restless-graves', progress: [1] },
        { questId: bountyIdOf(yesterday), progress: [4], definition: yesterday },
        { questId: bountyIdOf(today), progress: [0], definition: today },
      ],
      done: ['fighter-trial', bountyIdOf({ ...today, day: 1 }), bountyIdOf({ ...today, land: 'NorthWood' })],
      bounties: [yesterday, today],
    };
    const onDay = withBoardDay(log, 3, [], dreamer);
    expect(onDay).toEqual({
      log: { active: [log.active[0], log.active[2]], done: ['fighter-trial', bountyIdOf({ ...today, land: 'NorthWood' })], bounties: [today] },
      ranOut: 1,
    });
    expect(withBoardDay(log, 4, [], dreamer)).toEqual({ log: { active: [log.active[0]], done: ['fighter-trial'], bounties: [] }, ranOut: 2 });
    expect(withBoardDay(onDay.log, 3, [], dreamer)).toEqual({ log: onDay.log, ranOut: 0 });
  });
});

describe('the lines a quest is said in', () => {
  it('say a single objective with its count toward the goal', () => {
    expect(objectiveLines(quest('drawing-back-task'), [22.5]).map(({ labelKey, done, goal }) => [labelKey, done, goal])).toEqual([
      ['Mend 60 health on other dreamers.', 22, 60],
    ]);
    expect(objectiveLines(quest('cracked-skulls'), []).map(({ done, goal }) => [done, goal])).toEqual([[0, 3]]);
    // Held from a time when the quest asked for four.
    expect(objectiveLines(quest('moths-at-the-lamps'), [4]).map(({ done, goal }) => [done, goal])).toEqual([[3, 3]]);
  });

  it("merge a run said by one line into how many of it are met, as a trial's hidden places", () => {
    const [places] = objectiveLines(quest('mystic-trial'), [1, 0, 1]);
    expect([objectiveLines(quest('mystic-trial'), [1, 0, 1]).length, places!.done, places!.goal, places!.objectives.length]).toEqual([1, 2, 3, 3]);
  });
});

describe('a line a quest is said in', () => {
  const open = (questId: QuestId, progress: number[]): boolean[] => objectiveLines(quest(questId), progress).map((line) => line.open);

  it('is open until it is met, and in a quest in order not before those ahead of it are met', () => {
    expect([open('restless-graves', [3]), open('restless-graves', [4])]).toEqual([[true], [false]]);
    expect(open('newcomer-errand', [1, 1, 1, 0, 0])).toEqual([false, false, true, true]);
    expect([open('somebody-rings-back', [0, 0]), open('somebody-rings-back', [1, 0]), open('somebody-rings-back', [1, 20])]).toEqual([
      [true, false],
      [false, true],
      [false, false],
    ]);
  });
});

describe('the marker over a carrier', () => {
  const pugnax = { id: quest('fighter-trial').giver };
  const memor = { id: quest('restless-graves').giver };
  const wordPassed = (log: QuestLog): QuestLog => ({ ...log, done: [...log.done, 'word-for-memor-fighter'] });
  /** Pugnax's task turned in, so with his word passed he offers nothing more. */
  const taskDone = (log: QuestLog): QuestLog => ({ ...log, done: [...log.done, 'follow-through-task'] });
  /** Verna's own quests turned in, so she offers nothing more. */
  const vernasDone = (log: QuestLog): QuestLog => ({ ...log, done: [...log.done, 'the-first-green', 'a-word-to-the-orchards', 'hares-on-the-road'] });

  it('offers what the carrier gives a dreamer who may take it on', () => {
    expect(markerFor(pugnax, NO_QUESTS, NOBODY)).toBe('offer');
    expect(markerFor(pugnax, wordPassed(NO_QUESTS), ofRole('fighter'))).toBe('offer');
    expect(markerFor(pugnax, taskDone(wordPassed(NO_QUESTS)), ofRole('fighter'))).toBeUndefined();
    expect(markerFor(pugnax, NO_QUESTS, ofRole('healer'))).toBeUndefined();
    expect(markerFor(pugnax, holding(['healer-trial', [0]]), NOBODY)).toBeUndefined();
  });

  it('asks for the turn-in once every objective of a quest held is met, before any offer', () => {
    expect(markerFor(pugnax, holding(['fighter-trial', [1]]), NOBODY)).toBe('turnIn');
    expect(markerFor(pugnax, holding(['follow-through-task', [3]]), ofRole('fighter'))).toBe('turnIn');
  });

  it('shows where to return a quest held that is not finished yet', () => {
    expect(markerFor(pugnax, holding(['fighter-trial', [0]]), NOBODY)).toBe('inProgress');
    expect(markerFor(pugnax, wordPassed(holding(['follow-through-task', [1]])), ofRole('fighter'))).toBe('inProgress');
    expect(markerFor({ id: quest('healer-trial').turnIn }, holding(['fighter-trial', [0]]), NOBODY)).toBeUndefined();
  });

  it("hands a master's word on to Verna, where it is turned in", () => {
    const fighter = ofRole('fighter');
    const verna = { id: quest('word-for-memor-fighter').turnIn };
    expect(markerFor(verna, vernasDone(holding(['word-for-memor-fighter', [0]])), fighter)).toBe('turnIn');
    // With her first quests done, she has the next to offer once the word is handed in.
    expect(markerFor(verna, vernasDone(NO_QUESTS), fighter)).toBe('offer');
    expect(markerFor(verna, vernasDone(holding(['word-for-memor-fighter', [1]])), fighter)).toBe('turnIn');
    expect(
      markerFor(memor, { ...holding(['word-for-memor-fighter', [1]]), done: ['restless-graves', 'cracked-skulls', 'into-the-crypt'] }, fighter),
    ).toBeUndefined();
    expect(markerFor(pugnax, NO_QUESTS, fighter)).toBe('offer');
    expect(markerFor(pugnax, taskDone(holding(['word-for-memor-fighter', [0]])), fighter)).toBeUndefined();
    expect(markerFor(pugnax, taskDone(wordPassed(NO_QUESTS)), fighter)).toBeUndefined();
    expect(markerFor({ id: quest('healer-trial').giver }, NO_QUESTS, fighter)).toBeUndefined();
  });

  it("hands Libus's word on to Verna, where it is turned in", () => {
    const libus = { id: quest('newcomer-errand').giver };
    const verna = { id: quest('east-of-the-gate').turnIn };
    const errandDone: QuestLog = vernasDone({ active: [], done: ['newcomer-errand'], bounties: [] });
    expect(markerFor(libus, holding(['newcomer-errand', [1, 1, 1, 1, 0]]), NOBODY)).toBe('inProgress');
    // A visit still owed to Mercus is not one asking at Libus counts.
    expect(markerFor(libus, holding(['newcomer-errand', [0, 1, 1, 1, 1]]), NOBODY)).toBe('inProgress');
    expect(markerFor(libus, errandDone, NOBODY)).toBe('offer');
    expect(markerFor(verna, vernasDone(NO_QUESTS), NOBODY)).toBe('offer');
    const sent: QuestLog = vernasDone({ active: [{ questId: 'east-of-the-gate', progress: [0] }], done: ['newcomer-errand'], bounties: [] });
    // Speaking to Verna is all that is left, and the turn-in counts it, so she asks for the turn-in already.
    expect([markerFor(libus, sent, NOBODY), markerFor(verna, sent, NOBODY)]).toEqual([undefined, 'turnIn']);
    const met = advancedQuests(sent, visiting(verna.id));
    expect(met.active).toEqual([{ questId: 'east-of-the-gate', progress: [1] }]);
    expect([markerFor(verna, met, NOBODY), turnInFor('east-of-the-gate', met, NOBODY)]).toEqual(['turnIn', { questId: 'east-of-the-gate', progress: [1] }]);
    expect(markerFor(libus, vernasDone({ active: [], done: ['newcomer-errand', 'east-of-the-gate'], bounties: [] }), NOBODY)).toBeUndefined();
  });

  it('shows nothing over a carrier that gives and takes nothing', () => {
    expect(markerFor({ id: 'npc:EdariaShop/mercus', service: 'shopkeeper' }, NO_QUESTS, NOBODY)).toBeUndefined();
  });

  describe('names the quests behind it', () => {
    const verna = { id: quest('the-first-green').giver };
    const board = { id: 'fixture:EdariaSquare/fixture-1', service: 'bountyBoard' } as const;
    const arena: Bounty = { day: 3, land: 'EdariaArena', monsterKind: 'ghost', objective: 'driveOff', count: 6, reward: { coins: 72 } };
    const meadow: Bounty = { ...arena, land: 'BlossomMeadow', monsterKind: 'petal-wisp' };
    const held = (bounty: Bounty, done: number) => ({ questId: bountyIdOf(bounty), progress: [done], definition: bounty });
    const green = (done: number) => ({ questId: 'the-first-green' as const, progress: [done] });
    const hares = { questId: 'hares-on-the-road' as const, progress: [2] };
    /** Its one step is asking at Verna, which her turn-in counts. */
    const word = { questId: 'word-for-memor-fighter' as const, progress: [0] };

    it.each<[what: string, carrier: QuestCarrier, log: Partial<QuestLog>, mark: CarrierMark]>([
      [
        'quests ready to turn in, not one still open or a bounty',
        verna,
        { active: [green(5), hares, held(meadow, 6), word] },
        { marker: 'turnIn', held: [green(5), word] },
      ],
      [
        'bounties ready to turn in, not a quest still open',
        verna,
        { active: [green(4), held(meadow, 6)] },
        { marker: 'bountyTurnIn', held: [held(meadow, 6)] },
      ],
      ['the quests they may take on', pugnax, {}, { marker: 'offer', offers: ['follow-through-task', 'word-for-memor-fighter'] }],
      [
        'the bounties left, not one taken',
        board,
        { active: [held(arena, 0)], bounties: [arena, { ...arena, day: 4 }] },
        { marker: 'bountyOffer', bounties: [{ ...arena, day: 4 }] },
      ],
      [
        'what is still open there, not a quest returned elsewhere',
        verna,
        { active: [green(4), { questId: 'cracked-skulls', progress: [0] }, held(meadow, 5)] },
        { marker: 'inProgress', held: [green(4), held(meadow, 5)] },
      ],
    ])('%s', (_, carrier, log, mark) => {
      const whole = { ...NO_QUESTS, ...log };
      expect(carrierMark(carrier, whole, ofRole('fighter'))).toEqual(mark);
      expect(markerFor(carrier, whole, ofRole('fighter'))).toBe(mark.marker);
    });
  });
});
