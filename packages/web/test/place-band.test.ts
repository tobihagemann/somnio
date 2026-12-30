import { beforeEach, describe, expect, it } from 'vitest';
import { PlaceBand } from '@/ui/placeBand';
import { QUEST_BANNER_MS, QuestFeedback } from '@/ui/questFeedback';

const FRAME_MS = 100;

let nowMs: number;
let room: number;
let mapOpen: boolean;
let feedback: QuestFeedback;
let band: PlaceBand;
/** The names shown, in turn, each with how many ms into the test it showed. */
let shown: [string, number][];

beforeEach(() => {
  nowMs = 0;
  room = Infinity;
  mapOpen = false;
  feedback = new QuestFeedback();
  shown = [];
  band = new PlaceBand({
    say: (sector, onShown) =>
      feedback.showPlace(sector, (atMs) => {
        shown.push([sector, atMs]);
        onShown(atMs);
      }),
    drop: () => feedback.dropPlace(),
    cut: () => feedback.cutPlace(),
  });
});

/** Frame by frame, the player stands in the sector for the time given, or between two spaces. */
function stand(sector: string | undefined, forMs: number, isRoom = false): void {
  for (const untilMs = nowMs + forMs; nowMs < untilMs; nowMs += FRAME_MS) {
    band.follow(sector === undefined ? undefined : { sector, room: isRoom }, mapOpen, nowMs);
    feedback.tick(nowMs, room);
  }
}

describe('when the name of a place is said', () => {
  it('names a land once the player stood in it for a second, and once only', () => {
    stand('Meadow', 5000);
    stand('Wood', 1000);
    expect(shown).toEqual([]);
    stand('Wood', 60_000);
    expect(shown).toEqual([['Wood', 6000]]);
  });

  it('names a room at once', () => {
    stand('Edaria', 5000);
    stand(undefined, 300);
    stand('Inn', FRAME_MS, true);
    expect(shown).toEqual([['Inn', 5300]]);
  });

  it.each([
    ['a land', false],
    ['a room', true],
  ])('says nothing for %s the session begins in, but names the next place however soon it comes', (_label, isRoom) => {
    stand('First', 300, isRoom);
    stand('Wood', 5000);
    expect(shown).toEqual([['Wood', 1300]]);
  });

  it('names nothing for a border only brushed', () => {
    stand('Meadow', 5000);
    for (let times = 0; times < 20; times += 1) {
      stand('Wood', 900);
      stand('Meadow', 2000);
    }
    expect(shown).toEqual([]);
  });

  it('names each side of a border once while the player walks back and forth over it, and again 20 s after it showed', () => {
    stand('Meadow', 5000);
    for (let times = 0; times < 4; times += 1) {
      stand('Wood', 2000);
      stand('Meadow', 2000);
    }
    // The Meadow's waits for the Wood's to have had its time, by when the player is back in the Wood.
    expect(shown[0]).toEqual(['Wood', 6000]);
    expect(shown.map(([sector]) => sector)).toEqual(['Wood', 'Meadow']);
    const [, meadowMs] = shown[1]!;
    stand('Wood', 6000 + 20_000 - nowMs - 1000);
    stand('Meadow', meadowMs + 20_000 - nowMs - 1100);
    stand('Wood', 1100);
    expect(shown.slice(2).map(([sector]) => sector)).toEqual(['Wood']);
  });

  it('does not name a place later on because its 20 s ran out while the player stood in it', () => {
    stand('Meadow', 1000);
    stand('Inn', 5000, true);
    stand('Meadow', 5000);
    stand('Inn', 60_000, true);
    expect(shown.map(([sector]) => sector)).toEqual(['Inn', 'Meadow']);
  });

  it('starts anew once told to forget', () => {
    stand('Meadow', 1000);
    stand('Inn', 5000, true);
    band.forget();
    stand('Meadow', 5000);
    stand('Inn', 1000, true);
    expect(shown.map(([sector]) => sector)).toEqual(['Inn', 'Inn']);
  });
});

describe('a name held back by what stands in its place', () => {
  it('shows once there is room while the player is still there, and counts its 20 s from then', () => {
    stand('Meadow', 1000);
    room = 0;
    stand('Inn', 30_000, true);
    expect(shown).toEqual([]);
    room = Infinity;
    stand('Inn', 5000, true);
    stand('Meadow', 5000);
    stand('Inn', 5000, true);
    expect(shown).toEqual([
      ['Inn', 31_000],
      ['Meadow', 37_000],
    ]);
  });

  it.each([
    ['in another land', 'Wood'],
    ['between two spaces', undefined],
  ])('goes once the player stands %s, and is said when they come back', (_label, elsewhere) => {
    stand('Meadow', 1000);
    room = 0;
    stand('Inn', 5000, true);
    stand(elsewhere, FRAME_MS);
    room = Infinity;
    stand(elsewhere, 500);
    expect(shown).toEqual([]);
    stand('Inn', FRAME_MS, true);
    expect(shown).toEqual([['Inn', 6600]]);
  });

  it('is said again when cut off as it shows, but not once the player has left', () => {
    stand('Meadow', 1000);
    stand('Inn', 1000, true);
    room = 0;
    stand('Inn', 1000, true);
    room = Infinity;
    stand('Inn', 1000, true);
    expect(shown).toEqual([
      ['Inn', 1000],
      ['Inn', 3000],
    ]);
    stand('Wood', 500);
    room = 0;
    stand('Wood', 200);
    room = Infinity;
    stand('Wood', QUEST_BANNER_MS);
    expect(shown.slice(2)).toEqual([['Wood', 5000]]);
  });
});

describe('a name that shows as the player enters the next place', () => {
  it("goes as the player leaves the room by its door, and stays while they only brush a land's border", () => {
    stand('Meadow', 1000);
    stand('Inn', 500, true);
    expect(feedback.banner.textContent).toBe('Inn');
    stand(undefined, FRAME_MS);
    stand('Meadow', FRAME_MS);
    expect(feedback.banner.textContent).toBe('');
    stand('Wood', 1500);
    stand('Meadow', FRAME_MS);
    expect(feedback.banner.textContent).toBe('Wood');
  });

  it('gives way at once, to the next name or to none for a place said a moment ago', () => {
    stand('Meadow', 1000);
    stand('Inn', 500, true);
    stand('Shop', 500, true);
    expect(feedback.banner.textContent).toBe('Shop');
    stand('Inn', FRAME_MS, true);
    expect(feedback.banner.textContent).toBe('');
  });
});

describe('while the big map is open', () => {
  it('no name shows, and one that would have counts as said', () => {
    stand('Meadow', 1000);
    mapOpen = true;
    stand('Inn', 2000, true);
    expect(feedback.banner.textContent).toBe('');
    mapOpen = false;
    stand('Inn', 5000, true);
    stand('Meadow', 5000);
    stand('Inn', 5000, true);
    expect(shown.map(([sector]) => sector)).toEqual(['Meadow']);
  });

  it('a name that shows goes, one that waits counts as said, and another banner has its time', () => {
    stand('Meadow', 1000);
    stand('Inn', 500, true);
    expect(feedback.banner.textContent).toBe('Inn');
    mapOpen = true;
    stand('Inn', FRAME_MS, true);
    expect(feedback.banner.textContent).toBe('');
    mapOpen = false;

    feedback.showDone({ title: 'Restless Graves', returnTo: 'Return to Memor.' }, nowMs);
    stand('Shop', 500, true);
    mapOpen = true;
    stand('Shop', 500, true);
    expect(feedback.banner.textContent).toContain('Restless Graves');
    mapOpen = false;
    stand('Shop', 10_000, true);
    stand('Meadow', 5000);
    stand('Shop', 1000, true);
    expect(shown.map(([sector]) => sector)).toEqual(['Inn', 'Meadow']);
  });
});
