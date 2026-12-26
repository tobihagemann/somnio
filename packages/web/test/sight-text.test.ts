import { beforeEach, describe, expect, it } from 'vitest';
import { boardDay, boardTurnsAt, bountyIdOf } from '@somnio/core';
import type { PlacedSight, QuestLog } from '@somnio/core';
import { setLocale } from '@/i18n';
import { boardTip, sightTip } from '@/ui/sightText';

beforeEach(() => setLocale('en'));

describe('sightTip', () => {
  const placed = (sight: Partial<PlacedSight['sight']>, arms: PlacedSight['arms'] = []): PlacedSight => ({
    id: 'sight:Land/stone',
    sight: { id: 'stone', placement: 'stone', title: 'Serena', ...sight },
    position: { x: 0, z: 0 },
    arms,
  });

  it('says a title and a line in the language read', () => {
    const stone = placed({ line: 'She only wanted to lie down for a moment.' });
    expect(sightTip(stone, () => 0, new Map(), 1)).toEqual({ title: 'Serena', lines: ['She only wanted to lie down for a moment.'] });
    setLocale('de');
    expect(sightTip(stone, () => 0, new Map(), 1).lines).toEqual(['Sie wollte sich nur kurz hinlegen.']);
  });

  it('gives each arm the levels at home in its land in the color the highest reads in, and none to a land that keeps no nightmare', () => {
    const post = placed({ title: 'Signpost' }, [
      { land: 'EdariaSquare', facing: 180 },
      { land: 'Savanna', facing: 0 },
      { land: 'BeeFields', facing: 90 },
    ]);
    const levels = new Map([
      ['Savanna', { land: 'Savanna', lowest: 7, highest: 8 }],
      ['BeeFields', { land: 'BeeFields', lowest: 2, highest: 2 }],
    ]);
    expect(sightTip(post, (facing) => -facing, levels, 6).lines).toEqual([
      { way: -180, text: 'Edaria Square' },
      { way: -0, text: 'Savanna', level: 'Level 7 to 8', con: 'orange' },
      { way: -90, text: 'Bee Fields', level: 'Level 2', con: 'green' },
    ]);
  });
});

describe('boardTip', () => {
  it("counts the day's bounties taken, wherever they stand, and how long until new ones come, as the board's window does", () => {
    const day = boardDay(Date.UTC(2026, 11, 26, 12));
    const bounty = (land: string) =>
      ({ day, land, monsterKind: 'wolf', objective: 'driveOff', count: 3, reward: { coins: 10 } }) as unknown as QuestLog['bounties'][number];
    const bounties = [bounty('NorthWood'), bounty('Savanna'), bounty('Desert')];
    const log: QuestLog = { active: [], done: [bountyIdOf(bounties[0]!)], bounties };
    expect(boardTip(log, boardTurnsAt(day) - 90 * 60_000)).toEqual({ title: 'Bounty board', lines: ['1 of 3 taken today', 'New bounties in 1 h'] });
    expect(boardTip({ active: [], done: [], bounties: [] }, 0)).toEqual({ title: 'Bounty board', lines: ['No bounties today.'] });
  });
});
