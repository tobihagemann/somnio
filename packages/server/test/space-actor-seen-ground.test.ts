import { describe, expect, it } from 'vitest';
import registryJSON from '@somnio/core/data/ModelRegistry.json' with { type: 'json' };
import { NO_SEEN_GROUND, isSeen, reveal, sectorOrigin, seenGrid } from '@somnio/core';
import type { Point, Sector, SeenGround } from '@somnio/core';
import { SOMNIO_PROTOCOL_CONSTANTS, decodeBase64 } from '@somnio/protocol';
import type { SomnioMessage } from '@somnio/protocol';
import { STARTER_SECTOR } from '@somnio/data';
import { loadSectorFixtures } from '../../core/test/support/sectorFixture.ts';
import { outdoorSector } from '../../core/test/support/worldFixture.ts';
import { loadWorld } from '../src/sectors/sectorCache.ts';
import { characterOf, payloads } from './support/combat.ts';
import { recordingOutbox } from './support/frames.ts';
import { attachPlayer, makeClockedSpace, makeSectorLine, makeWorld } from './support/sectorFactory.ts';

/** A line of three lands, and Edaria out of reach of them. */
const LANDS = [...makeSectorLine(), outdoorSector('EdariaSquare', { x: 0, z: 100 })];

/** The space `spaceId` of a world of `LANDS`, where every dreamer joins on an outbox that records what it is sent. */
function lands(spaceId?: string) {
  const { clock, space } = makeClockedSpace(makeWorld(LANDS), spaceId);
  const join = (at: Point, seen: SeenGround = NO_SEEN_GROUND) => {
    const { outbox, sent } = recordingOutbox();
    const { entityId } = attachPlayer(space, at, 'tester', { ...(spaceId === undefined ? {} : { spaceId }), outbox, character: { seen } });
    return { entityId, sent };
  };
  const move = (entityId: string, to: Point) => {
    clock.ms += 1000;
    space.handleMove({ ...to, facing: 90, gait: 'jog', placementRevision: 0 }, entityId);
  };
  return { space, join, move };
}

/** The bits of `LANDS` explored from the points. */
function explored(...points: Point[]): SeenGround {
  return points.reduce((seen, point) => reveal(seen, LANDS, point).seen, NO_SEEN_GROUND);
}

/** The ground each `seenGround` frame carries, in order. */
function told(messages: readonly SomnioMessage[]): SeenGround[] {
  return payloads(messages, 'seenGround').map((payload) => new Map(payload.lands.map(({ sector, cells }) => [sector, decodeBase64(cells)])));
}

/** The lands whose bits differ between the two. */
function gained(before: SeenGround, after: SeenGround): SeenGround {
  return new Map([...after].filter(([name, cells]) => Buffer.compare(cells, before.get(name) ?? new Uint8Array()) !== 0));
}

describe('explored ground', () => {
  it('is told whole at a join, right after the quests, with the ground round where the dreamer stands', () => {
    const { space, join } = lands();
    const { entityId, sent } = join({ x: 5, z: 10 }, explored({ x: 55, z: 10 }));
    const all = explored({ x: 55, z: 10 }, { x: 5, z: 10 });
    expect(sent[sent.findIndex(({ tag }) => tag === 'quests') + 1]?.tag).toBe('seenGround');
    space.step(0.05);
    expect(told(sent)).toEqual([all]);
    expect(characterOf(space, entityId).seen).toEqual(all);
  });

  it('grows with a move, and the step tells the dreamer alone the whole bits of each land that gained some', () => {
    const { space, join, move } = lands();
    const mover = join({ x: 5, z: 10 });
    const peer = join({ x: 6, z: 12 });
    const path = [5, 8, 11].map((x) => ({ x, z: 10 }));
    for (const to of path.slice(1)) move(mover.entityId, to);
    space.step(0.05);
    const all = explored(...path);
    // From x 5 no cell of Middle lies in reach, and from x 11 some do.
    expect([...gained(explored(path[0]!), all).keys()]).toEqual(['West', 'Middle']);
    expect(told(mover.sent).slice(1)).toEqual([gained(explored(path[0]!), all)]);
    expect(characterOf(space, mover.entityId).seen).toEqual(all);
    space.step(0.05);
    expect(told(mover.sent)).toHaveLength(2);
    expect(told(peer.sent)).toHaveLength(1);
  });

  it('grows for both dreamers of a swap', () => {
    const { space, join } = lands();
    const [east, west] = [
      { x: 10, z: 10 },
      { x: 9.2, z: 10 },
    ];
    const swapper = join(east);
    const swapped = join(west);
    space.handleTarget(swapped.entityId, swapper.entityId);
    space.handleSwap(swapped.entityId, swapper.entityId);
    space.step(0.05);
    const both = explored(east, west);
    for (const [{ entityId, sent }, from] of [
      [swapper, east],
      [swapped, west],
    ] as const) {
      expect(characterOf(space, entityId).seen).toEqual(both);
      expect(told(sent).slice(1)).toEqual([gained(explored(from), both)]);
    }
  });

  it('stays as it was for a refused move and a turn on the spot', () => {
    const { space, join, move } = lands();
    const at = { x: 5, z: 10 };
    const { entityId, sent } = join(at);
    move(entityId, { x: 19, z: 10 });
    expect(payloads(sent, 'correction')).toEqual([at]);
    move(entityId, at);
    space.step(0.05);
    expect(told(sent)).toHaveLength(1);
    expect(characterOf(space, entityId).seen).toEqual(explored(at));
  });

  it('is told whole in a room too, which adds none', () => {
    const { space, join, move } = lands(STARTER_SECTOR);
    const seen = explored({ x: 5, z: 10 });
    const { entityId, sent } = join({ x: 5, z: 5 }, seen);
    move(entityId, { x: 7, z: 5 });
    space.step(0.05);
    expect(characterOf(space, entityId)).toMatchObject({ position: { x: 7, z: 5 }, seen });
    expect(told(sent)).toEqual([seen]);
  });

  it('leaves out the lands this build does not have and bits that do not fit their land, which stay stored', () => {
    const { columns, rows } = seenGrid(LANDS[0]!);
    const whole = new Uint8Array((columns * rows) / 8).fill(255);
    const stored: SeenGround = new Map([
      ['Gone', whole],
      ['West', new Uint8Array(whole.length - 1).fill(255)],
      ['Middle', new Uint8Array(whole.length + 1).fill(255)],
      ['EdariaSquare', new Uint8Array()],
      ['East', whole],
    ]);
    // In a room, which adds none.
    const { space, join } = lands(STARTER_SECTOR);
    const { entityId, sent } = join({ x: 5, z: 5 }, stored);
    expect(told(sent)).toEqual([new Map([['East', whole]])]);
    expect(characterOf(space, entityId).seen).toEqual(stored);
  });

  it('is told of as many lands as a frame may carry in a world that has more', () => {
    const most = SOMNIO_PROTOCOL_CONSTANTS.maxSeenLands;
    const sectors = Array.from({ length: most + 2 }, (_, index) => outdoorSector(`Land${index}`, { x: 40 * index, z: 0 }));
    const seen = sectors.reduce<SeenGround>((all, _, index) => reveal(all, sectors, { x: 40 * index + 10, z: 10 }).seen, NO_SEEN_GROUND);
    const { space } = makeClockedSpace(makeWorld(sectors), STARTER_SECTOR);
    // It decodes each frame as it is sent.
    const { outbox, sent } = recordingOutbox();
    attachPlayer(space, { x: 5, z: 5 }, 'tester', { spaceId: STARTER_SECTOR, outbox, character: { seen } });
    expect([seen.size, told(sent).map((lands) => lands.size)]).toEqual([most + 2, [most]]);
  });

  it('is Edaria and the ground round them for a dreamer who joins in the Bee Fields with none stored', () => {
    const sectors = loadSectorFixtures();
    const outdoors = sectors.filter((sector) => sector.kind === 'outdoor');
    const { space } = makeClockedSpace(loadWorld(new Map(sectors.map((sector) => [sector.name, sector])), registryJSON));
    const fields = sectors.find((sector) => sector.name === 'BeeFields')!;
    const middle = (sector: Sector): Point => {
      const origin = sectorOrigin(sector);
      return { x: origin.x + sector.size.width / 2, z: origin.z + sector.size.depth / 2 };
    };
    const { outbox, sent } = recordingOutbox();
    const at = middle(fields);
    attachPlayer(space, at, 'tester', { outbox });
    const seen = told(sent)[0]!;
    expect([...seen.keys()]).toEqual(['BeeFields']);
    expect(isSeen(seen, fields, at)).toBe(true);
    expect(isSeen(seen, fields, { x: at.x + 13, z: at.z })).toBe(false);
    expect(
      outdoors
        .filter((sector) => isSeen(seen, sector, middle(sector)))
        .map(({ name }) => name)
        .sort(),
    ).toEqual(['BeeFields', 'EdariaSquare']);
  });
});
