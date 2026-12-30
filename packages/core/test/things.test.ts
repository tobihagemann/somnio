import { THING_VERBS } from '@somnio/protocol';
import type { Thing } from '@somnio/protocol';
import { describe, expect, it } from 'vitest';
import { bundledModelRegistry, movementBetween, objectModel } from '../src/modelRegistry.ts';
import { BOSS_MOVES } from '../src/monsterKinds.ts';
import { NO_QUESTS, QUESTS, questComplete, withFall } from '../src/quests.ts';
import type { ActiveQuest, QuestLog } from '../src/quests.ts';
import type { Sector } from '../src/sector.ts';
import { distance, outlineBounds } from '../src/geometry.ts';
import { inReach } from '../src/reach.ts';
import { bundledSoundRegistry } from '../src/soundRegistry.ts';
import { HANDLING, groupDone, placedThings, storedThings, thingChanges, thingId, thingStanding, withHandled } from '../src/things.ts';
import { loadSectorFixtures } from './support/sectorFixture.ts';
import { outdoorSector } from './support/worldFixture.ts';

const sectors = loadSectorFixtures();
const sectorOf = (name: string): Sector => sectors.find((sector) => sector.name === name)!;
const POTS = sectorOf('EarlySummer').things;
const POT_IDS = POTS.map(({ id }) => thingId('EarlySummer', id));
const holding = (...active: ActiveQuest[]): QuestLog => ({ ...NO_QUESTS, active });
const SMOKE = holding({ questId: 'smoke-for-the-swarm', progress: [0] });

describe('handling a thing', () => {
  it('counts each thing of the group once toward the quest, and names it in the log', () => {
    const [first, second, third] = POTS as [Thing, Thing, Thing];
    expect(thingStanding(NO_QUESTS, 'EarlySummer', first)).toBe('scenery');
    expect(thingStanding(SMOKE, 'EarlySummer', first)).toBe('open');
    const one = withHandled(SMOKE, 'EarlySummer', first);
    expect(one.active).toEqual([{ questId: 'smoke-for-the-swarm', progress: [1], handled: [POT_IDS[0]] }]);
    expect(thingStanding(one, 'EarlySummer', first)).toBe('done');
    expect(withHandled(one, 'EarlySummer', first)).toBe(one);
    const all = [second, third].reduce((log, thing) => withHandled(log, 'EarlySummer', thing), one);
    expect(questComplete(all.active[0]!)).toBe(true);
    expect(groupDone(one, sectorOf('EarlySummer'), 'smudge-pots')).toBe(false);
    expect(groupDone(all, sectorOf('EarlySummer'), 'smudge-pots')).toBe(true);
  });

  it('asks for no more things of a group than the quest counts, though others are left', () => {
    const poppies = sectorOf('PoppyMeadow').things.filter(({ group }) => group === 'tall-poppies');
    const cut = poppies.slice(0, 5).reduce((log, poppy) => withHandled(log, 'PoppyMeadow', poppy), holding({ questId: 'red-for-sana', progress: [0] }));
    expect(questComplete(cut.active[0]!)).toBe(true);
    const left = poppies.slice(5);
    expect(left.length).toBeGreaterThan(0);
    expect(left.map((poppy) => thingStanding(cut, 'PoppyMeadow', poppy))).toEqual(left.map(() => 'scenery'));
    expect(left.reduce((log, poppy) => withHandled(log, 'PoppyMeadow', poppy), cut)).toBe(cut);
  });

  it('leaves a thing done once its quest is turned in, and as it was once the quest is given up', () => {
    expect(thingStanding({ active: [], done: ['smoke-for-the-swarm'], bounties: [] }, 'EarlySummer', POTS[0]!)).toBe('done');
    expect(thingStanding(NO_QUESTS, 'EarlySummer', POTS[0]!)).toBe('scenery');
  });

  it('asks for nothing of the same group in another sector', () => {
    expect(thingStanding(SMOKE, 'PoppyMeadow', POTS[0]!)).toBe('scenery');
  });

  it('shows a thing nobody handles done only while a quest held has met its objective', () => {
    const gate = sectorOf('Savanna').things.find(({ group }) => group === 'thorn-pen')!;
    expect(thingStanding(holding({ questId: 'show-it-your-back', progress: [0] }), 'Savanna', gate)).toBe('scenery');
    expect(thingStanding(holding({ questId: 'show-it-your-back', progress: [1] }), 'Savanna', gate)).toBe('done');
    expect(thingStanding({ active: [], done: ['show-it-your-back'], bounties: [] }, 'Savanna', gate)).toBe('scenery');
  });

  it('keeps what was handled through a fall, of a quest that does not start over by one', () => {
    const one = withHandled(SMOKE, 'EarlySummer', POTS[0]!);
    expect(withFall(one)).toBe(one);
  });
});

it('reaches a thing from an arm beside what its model blocks, turned as it stands', () => {
  const registry = bundledModelRegistry();
  const sector = outdoorSector(
    'Land',
    { x: 100, z: 0 },
    {
      placements: [{ id: 'well', modelId: 'sand-well-buried', x: 10, z: 10, yaw: 90, elevation: 0 }],
      things: [{ id: 'well', placement: 'well', group: 'wells', verb: 'dig' }],
    },
  );
  const [well] = placedThings(sector, registry);
  const west = -Math.min(...objectModel(registry, 'sand-well-buried')!.colliders.map((outline) => outlineBounds(outline).x));
  expect(well!.id).toBe('thing:Land/well');
  // Turned a quarter, its west side faces south, further out than any other.
  expect(inReach(well!, { x: 110, z: 10 + west + 0.6 })).toBe(true);
  expect(inReach(well!, { x: 110 + west + 0.6, z: 10 })).toBe(false);
});

it('reads stored things as the wire does, and nothing else', () => {
  expect(storedThings(['thing:Land/well'])).toEqual(['thing:Land/well']);
  expect(storedThings(['thing:Land/well', 'thing:Land/well'])).toBeUndefined();
  expect(storedThings({ well: true })).toBeUndefined();
});

it('gives every verb a time a dreamer waits out', () => {
  expect(Object.keys(HANDLING)).toEqual([...THING_VERBS]);
  for (const { seconds } of Object.values(HANDLING)) expect(seconds).toBeGreaterThanOrEqual(1);
});

describe('the committed things', () => {
  const registry = bundledModelRegistry();
  const withThings = sectors.filter(({ things }) => things.length > 0);

  it('draws each thing done as a registered model that blocks what the thing itself blocks', () => {
    for (const sector of withThings) {
      for (const thing of sector.things) {
        const { id, doneModelId } = thing;
        if (doneModelId === undefined) continue;
        const done = objectModel(registry, doneModelId);
        expect(done, `${sector.name} ${id}`).toBeDefined();
        for (const change of thingChanges(thing)) {
          const placed = objectModel(registry, sector.placements.find((candidate) => candidate.id === change.placement)!.modelId)!;
          expect(objectModel(registry, change.doneModelId)?.colliders, `${sector.name} ${id} ${change.placement}`).toEqual(placed.colliders);
        }
      }
    }
  });

  it('moves and sounds each thing as it is handled, a lamp from the moment it is lit and any other before it is done', () => {
    const { movements: sounds } = bundledSoundRegistry();
    for (const sector of withThings) {
      for (const { id, placement, verb, doneModelId } of sector.things) {
        if (doneModelId === undefined) continue;
        const { modelId } = sector.placements.find((candidate) => candidate.id === placement)!;
        const found = movementBetween(registry, modelId, doneModelId);
        const name = `${sector.name} ${id}`;
        expect(found, name).toBeDefined();
        const { stem, start } = found!.movement;
        expect(sounds[stem]?.length, name).toBeGreaterThan(0);
        if (verb === undefined) expect(start, name).toBe(0);
        else if (verb === 'light') expect(start, name).toBe(HANDLING.light.seconds);
        else expect(start, name).toBeLessThan(HANDLING[verb].seconds);
      }
    }
  });

  it('has the water of each sluice run down its whole ditch, piece after piece away from the gate, once its gate is open', () => {
    const oasis = sectorOf('Oasis');
    const at = (id: string) => oasis.placements.find((candidate) => candidate.id === id)!;
    const sluices = oasis.things.filter(({ group }) => group === 'sluices');
    for (const { id, placement, also } of sluices) {
      const away = also!.map((piece) => distance(at(placement), at(piece.placement)));
      expect(
        away.map((meters) => Math.round(meters / 1.6)),
        id,
      ).toEqual(also!.map((_, index) => index + 1));
      const begins = also!.map(({ after }) => after);
      expect(begins, id).toEqual(begins.toSorted((a, b) => a - b));
      expect(begins[0], id).toBeGreaterThan(movementBetween(registry, 'sluice-shut', 'sluice-open')!.movement.contacts[0]!);
    }
    const ditches = oasis.placements.flatMap(({ id, modelId }) => (modelId === 'sluice-ditch' ? [id] : []));
    expect(sluices.flatMap(({ also }) => also!.map((piece) => piece.placement))).toEqual(ditches);
    expect(movementBetween(registry, 'sluice-ditch', 'sluice-ditch-wet')?.movement.start).toBe(0);
  });

  it('moves every change a boss makes to a rock of its chamber but the mending of a crack', () => {
    const { whole, cracked, down } = BOSS_MOVES.sunmane.charge.rocks;
    const changes = [
      [whole, cracked],
      [whole, down],
      [cracked, down],
      [down, whole],
    ] as const;
    expect(changes.map(([from, to]) => movementBetween(registry, from, to)?.movement.turn)).toEqual(['run', 'stands', 'stands', 'stands']);
  });

  it('holds as many things of a group as a quest asks for', () => {
    for (const [id, { objectives }] of Object.entries(QUESTS)) {
      for (const objective of objectives) {
        if (objective.kind !== 'handle') continue;
        const things = sectors.find(({ name }) => name === objective.sector)!.things.filter(({ group }) => group === objective.things);
        expect(things.length, id).toBeGreaterThanOrEqual(objective.count);
        expect(
          things.every(({ verb }) => verb !== undefined),
          id,
        ).toBe(true);
      }
    }
  });
});
