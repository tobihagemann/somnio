import { describe, expect, it } from 'vitest';
import type { Sector } from '@somnio/core';
import { captureClipboard, insertClipboard, isClipboardEmpty } from '@/editor/clipboard';
import { EditorDocument } from '@/editor/document';
import { removeAllSelections } from '@/editor/selection';
import { emptySector } from './helpers/editorFixture';

/**
 * The clipboard over the in-page record buffer — anchor placement, duplicate offsets, fresh ids,
 * doors and fixtures following their placement, and source-order capture.
 */

const house = { id: 'house-1', modelId: 'house', x: 6, z: 6, yaw: 90, elevation: 0 };
const door = { id: 'to-shop', placement: 'house-1', anchor: 'main', target: { sector: 'Shop', door: 'exit' } };
const board = { id: 'notice-board-1', modelId: 'notice-board', x: 3, z: 3, yaw: 35, elevation: 0 };
const fixture = { id: 'fixture-1', placement: 'notice-board-1', service: 'bountyBoard' } as const;

describe('paste placement', () => {
  it('anchors the payload bounding corner at the cursor, preserving offsets', () => {
    const source = emptySector({ placements: [house], blockers: [{ id: 'blocker-1', x: 7, z: 9, width: 1, depth: 1, yaw: 0 }] });
    const clipboard = captureClipboard(
      [
        { kind: 'placement', id: 'house-1' },
        { kind: 'blocker', id: 'blocker-1' },
      ],
      source,
    );
    const target = emptySector();
    const inserted = insertClipboard(clipboard, target, { x: 12, z: 12 }, 0.5);
    expect(inserted).toEqual([
      { kind: 'placement', id: 'house-1' },
      { kind: 'blocker', id: 'blocker-1' },
    ]);
    expect(target.placements).toEqual([{ ...house, x: 12, z: 12 }]);
    expect(target.blockers[0]).toMatchObject({ x: 13, z: 15 });
  });

  it('offsets every clone by the fallback step on duplicate and gives it the next free id', () => {
    const body = emptySector({
      npcs: [{ id: 'npc-1', name: 'Libus', characterModelId: 'libus', x: 5.12, z: 5.12, facing: 90, greeting: 'Hallo', dialog: [] }],
      monsterSpawns: [{ id: 'spawn-1', kind: 'ghost', x: 1, z: 1, width: 2, depth: 2, maxAlive: 3, eliteChance: 0 }],
      ground: {
        backgroundMaterialId: 'grass-meadow',
        marks: [
          {
            id: 'mark-1',
            materialId: 'dirt-path',
            opacity: 1,
            shape: {
              kind: 'stroke',
              radius: 1,
              points: [
                { x: 3, z: 10 },
                { x: 6, z: 12 },
              ],
            },
          },
        ],
      },
    });
    const selection = [
      { kind: 'npc', id: 'npc-1' },
      { kind: 'monsterSpawn', id: 'spawn-1' },
      { kind: 'mark', id: 'mark-1' },
    ] as const;
    expect(insertClipboard(captureClipboard(selection, body), body, undefined, 0.1)).toEqual([
      { kind: 'npc', id: 'npc-2' },
      { kind: 'monsterSpawn', id: 'spawn-2' },
      { kind: 'mark', id: 'mark-2' },
    ]);
    expect(body.npcs[1]).toEqual({ ...body.npcs[0], id: 'npc-2', x: 5.22, z: 5.22 });
    expect(body.monsterSpawns[1]).toEqual({ ...body.monsterSpawns[0], id: 'spawn-2', x: 1.1, z: 1.1 });
    expect(body.ground.marks[1]).toEqual({
      ...body.ground.marks[0],
      id: 'mark-2',
      shape: {
        kind: 'stroke',
        radius: 1,
        points: [
          { x: 3.1, z: 10.1 },
          { x: 6.1, z: 12.1 },
        ],
      },
    });
  });

  /** A mark moves whole: pasted against the sector's edge, it stops where the codec bounds its points, its shape intact. */
  it('stops a pasted mark at the edge of where its points may lie', () => {
    const body = emptySector({
      ground: {
        backgroundMaterialId: 'grass-meadow',
        marks: [
          {
            id: 'mark-1',
            materialId: 'dirt-path',
            opacity: 1,
            shape: {
              kind: 'stroke',
              radius: 1,
              points: [
                { x: 3, z: 10 },
                { x: 6, z: 12 },
              ],
            },
          },
        ],
      },
    });
    insertClipboard(captureClipboard([{ kind: 'mark', id: 'mark-1' }], body), body, { x: 19, z: 10 }, 0.1);
    // A 1 m stroke's points stay 0.175 m inside the 20 m sector.
    expect(body.ground.marks[1]!.shape.points).toEqual([
      { x: 16.825, z: 10 },
      { x: 19.825, z: 12 },
    ]);
  });

  it('narrows a stroke pasted into a sector too small for its width, keeping the rest of the paste', () => {
    const wide = { id: 'mark-1', materialId: 'dirt-path', opacity: 1, shape: { kind: 'stroke' as const, radius: 8, points: [{ x: 20, z: 20 }] } };
    const source = emptySector({ size: { width: 40, depth: 40 }, ground: { backgroundMaterialId: 'grass-meadow', marks: [wide] }, placements: [house] });
    const clipboard = captureClipboard(
      [
        { kind: 'placement', id: 'house-1' },
        { kind: 'mark', id: 'mark-1' },
      ],
      source,
    );
    const target = emptySector({ size: { width: 3.6, depth: 3.6 } });

    insertClipboard(clipboard, target, { x: 1, z: 1 }, 0.5);

    expect(target.ground.marks[0]!.shape).toMatchObject({ kind: 'stroke', radius: 2.625 });
    expect(new EditorDocument().commit('Paste', target)).toEqual({ accepted: true });
  });

  it('attaches a pasted door to the pasted placement', () => {
    const body = emptySector({ placements: [house], doors: [door] });
    const clipboard = captureClipboard(
      [
        { kind: 'door', id: 'to-shop' },
        { kind: 'placement', id: 'house-1' },
      ],
      body,
    );
    const inserted = insertClipboard(clipboard, body, undefined, 1);
    expect(inserted).toEqual([
      { kind: 'placement', id: 'house-2' },
      { kind: 'door', id: 'to-shop-1' },
    ]);
    expect(body.doors).toEqual([door, { ...door, id: 'to-shop-1', placement: 'house-2' }]);
    // The original keeps its own placement and target.
    expect(body.placements.map((placement) => placement.id)).toEqual(['house-1', 'house-2']);
  });

  it("carries a placement's fixture with it, under a fresh id on the pasted placement", () => {
    const body = emptySector({ placements: [board], fixtures: [fixture] });
    const clipboard = captureClipboard([{ kind: 'placement', id: 'notice-board-1' }], body);
    expect(clipboard.fixtures).toEqual([fixture]);
    insertClipboard(clipboard, body, undefined, 1);
    expect(body.fixtures).toEqual([fixture, { ...fixture, id: 'fixture-2', placement: 'notice-board-2' }]);
    expect(new EditorDocument().commit('Paste', body)).toEqual({ accepted: true });
  });

  it('has a pasted thing change the pasted placements it changes besides, and none that was left behind', () => {
    const change = { doneModelId: 'rug', after: 1 };
    const thing = { id: 'thing-1', placement: 'house-1', group: 'sluices', verb: 'open' as const, doneModelId: 'rug' };
    const things = [{ ...thing, also: [{ placement: 'notice-board-1', ...change }] }];
    for (const [ids, also] of [
      [['house-1', 'notice-board-1'], [{ placement: 'notice-board-2', ...change }]],
      [['house-1'], undefined],
    ] as const) {
      const body = emptySector({ placements: [house, board], things: structuredClone(things) });
      const carried = ids.map((id) => ({ kind: 'placement' as const, id }));
      insertClipboard(captureClipboard(carried, body), body, undefined, 1);
      expect(body.things[1]).toEqual({ ...thing, id: 'thing-2', placement: 'house-2', ...(also === undefined ? {} : { also }) });
      expect(new EditorDocument().commit('Paste', body)).toEqual({ accepted: true });
    }
  });

  it("points a pasted signpost's arms at the pasted placements, and leaves out one whose arms were all left behind", () => {
    const sight = { id: 'sight-1', placement: 'house-1', title: 'Signpost' };
    const arms = [{ placement: 'notice-board-1', land: 'Savanna' }];
    for (const [ids, line, pasted] of [
      [['house-1', 'notice-board-1'], undefined, [{ ...sight, id: 'sight-2', placement: 'house-2', arms: [{ placement: 'notice-board-2', land: 'Savanna' }] }]],
      [['house-1'], 'North.', [{ ...sight, id: 'sight-2', placement: 'house-2', line: 'North.' }]],
      [['house-1'], undefined, []],
    ] as const) {
      const original = { ...sight, ...(line === undefined ? {} : { line }), arms };
      const body = emptySector({ placements: [house, board], sights: [structuredClone(original)] });
      const carried = ids.map((id) => ({ kind: 'placement' as const, id }));
      insertClipboard(captureClipboard(carried, body), body, undefined, 1);
      expect(body.sights).toEqual([original, ...pasted]);
      expect(new EditorDocument().commit('Paste', body)).toEqual({ accepted: true });
    }
  });

  it('has the copy of a thing wake the copy of its sleeper and calm the copy of its eggs, and drops a link to what did not come or has no group there', () => {
    const thing = { id: 'thing-1', placement: 'house-1', group: 'bells', verb: 'light' as const };
    const sleeper = { id: 'npc-1', name: 'Libus', characterModelId: 'hero', x: 5, z: 5, facing: 90, dialog: [], pose: 'lying' as const, wokenBy: 'thing-1' };
    const eggs = {
      id: 'spawn-1',
      kind: 'brood-egg' as const,
      x: 1,
      z: 1,
      width: 2,
      depth: 2,
      maxAlive: 3,
      eliteChance: 0,
      hatches: { kind: 'brood-grub' as const, calmedBy: 'bells' },
    };
    const source = (): Sector =>
      emptySector({ placements: [house], things: [structuredClone(thing)], npcs: [structuredClone(sleeper)], monsterSpawns: [structuredClone(eggs)] });
    const both = [
      { kind: 'npc' as const, id: 'npc-1' },
      { kind: 'monsterSpawn' as const, id: 'spawn-1' },
    ];
    const whole = captureClipboard([{ kind: 'placement', id: 'house-1' }, ...both], source());
    const alone = captureClipboard(both, source());
    for (const [clipboard, into, wokenBy, calmedBy] of [
      [whole, source(), 'thing-2', 'bells'],
      // The original's group still calms them, but nothing wakes a copy that came without its thing.
      [alone, source(), undefined, 'bells'],
      [whole, emptySector(), 'thing-1', 'bells'],
      [alone, emptySector(), undefined, undefined],
    ] as const) {
      insertClipboard(clipboard, into, undefined, 1);
      expect([into.npcs.at(-1)!.wokenBy, into.monsterSpawns.at(-1)!.hatches!.calmedBy]).toEqual([wokenBy, calmedBy]);
      expect(new EditorDocument().commit('Paste', into)).toEqual({ accepted: true });
    }
  });

  it('has nothing wake the copy of a sleeper that came without its thing, though another thing or the copy of one took its id', () => {
    const things = ['house-1', 'house-2'].map((placement, index) => ({ id: `thing-${index + 1}`, placement, group: 'bells', verb: 'light' as const }));
    const sleeper = { id: 'npc-1', name: 'Libus', characterModelId: 'hero', x: 5, z: 5, facing: 90, dialog: [], pose: 'lying' as const, wokenBy: 'thing-1' };
    const body = emptySector({ placements: [house, { ...house, id: 'house-2', x: 12 }], things, npcs: [sleeper] });
    const copied = captureClipboard(
      [
        { kind: 'npc', id: 'npc-1' },
        { kind: 'placement', id: 'house-2' },
      ],
      body,
    );
    const alone = captureClipboard([{ kind: 'npc', id: 'npc-1' }], body);
    removeAllSelections([{ kind: 'placement', id: 'house-1' }], body);
    insertClipboard(copied, body, undefined, 1);
    expect(body.things.map(({ id }) => id)).toEqual(['thing-2', 'thing-1']);
    expect(body.npcs.at(-1)).not.toHaveProperty('wokenBy');
    insertClipboard(alone, body, undefined, 1);
    expect(body.npcs).toHaveLength(3);
    expect(body.npcs.at(-1)).not.toHaveProperty('wokenBy');
  });
});

describe('capture', () => {
  it('leaves out a door copied without its placement', () => {
    const body = emptySector({ placements: [house], doors: [door] });
    expect(isClipboardEmpty(captureClipboard([{ kind: 'door', id: 'to-shop' }], body))).toBe(true);
    expect(captureClipboard([{ kind: 'placement', id: 'house-1' }], body).doors).toEqual([]);
  });

  it('skips selections of records that are gone, and the one spawn point', () => {
    const blockers = [{ id: 'blocker-1', x: 0, z: 0, width: 1, depth: 1, yaw: 0 }];
    const source = emptySector({ blockers, spawn: { x: 1, z: 1, facing: 0 } });
    const clipboard = captureClipboard(
      [
        { kind: 'blocker', id: 'blocker-1' },
        { kind: 'blocker', id: 'gone' },
        { kind: 'npc', id: 'gone' },
        { kind: 'spawn', id: 'spawn' },
      ],
      source,
    );
    expect(clipboard).toEqual({ placements: [], blockers, doors: [], fixtures: [], things: [], sights: [], npcs: [], monsterSpawns: [], marks: [] });
  });

  it('preserves source-array order so pasted stacking cannot shuffle, and copies rather than aliases', () => {
    const blockers = ['a', 'b', 'c'].map((id, index) => ({ id, x: index, z: index, width: 4, depth: 4, yaw: 0 }));
    const source = emptySector({ blockers });
    const clipboard = captureClipboard(
      [
        { kind: 'blocker', id: 'c' },
        { kind: 'blocker', id: 'a' },
        { kind: 'blocker', id: 'b' },
      ],
      source,
    );
    expect(clipboard.blockers).toEqual(blockers);
    source.blockers[0]!.x = 99;
    expect(clipboard.blockers[0]?.x).toBe(0);
  });
});
