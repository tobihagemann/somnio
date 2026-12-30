import { afterEach, describe, expect, it, vi } from 'vitest';
import { bundledModelRegistry, dialogLine, peopleBody, rectContains, seatAt, sectorRect, speechReadSeconds } from '@somnio/core';
import { setLocale } from '@/i18n';
import type { PlacedSeat, Point } from '@somnio/core';
import type { Outfit, SectorView } from '@somnio/protocol';
import type { ClientEntity, RaiseProgress, SpeechBubbleRequest } from '@/client';
import { SplashDirector } from '@/splash/director';
import type { SplashSurface } from '@/splash/director';
import { SPLASH_REEL, shotFocus } from '@/splash/reel';
import type { SplashShot, Viewport } from '@/splash/reel';
import { WorldScene } from '@/scene/worldScene';
import type { ViewSweep } from '@/scene/worldScene';
import { rasterizeGround } from '@/scene/groundField';
import { committedSectors } from '@/splash/sectors';
import { heldJobs } from './helpers/heldJobs';
import { stubModelAssets } from './helpers/modelAssets';
import { recordingRenderer } from './helpers/recordingRenderer';

/**
 * The director against a surface that records what it is asked to draw, with small reels of the
 * test's own over the committed sectors, stepped at a fixed frame.
 */

const registry = bundledModelRegistry();
const FRAME = 0.05;
const VIEWPORT: Viewport = { width: 1440, height: 900 };

type Call = { name: keyof SplashSurface; args: unknown[]; dip: number };

/** A surface that records every call, and the dip the director stood at as it was made. */
function recordingSurface(): {
  surface: SplashSurface;
  calls: Call[];
  watch: (director: SplashDirector) => void;
  fail: (name: keyof SplashSurface, when: (call: Call) => boolean) => void;
  /**
   * Whether the scene reports what it draws as settled, which it does unless a test says otherwise,
   * whether models of it are still to come, the sectors whose grounds it has still to paint, and which sectors a sweep frames, every one unless a
   * test says otherwise.
   */
  scene: { settled: boolean; loading: boolean; unpainted: Set<string>; frames: (sector: SectorView, sweep: ViewSweep) => boolean };
} {
  const scene = { settled: true, loading: false, unpainted: new Set<string>(), frames: (_sector: SectorView, _sweep: ViewSweep): boolean => true };
  const calls: Call[] = [];
  let director: SplashDirector | undefined;
  let failing: { name: keyof SplashSurface; when: (call: Call) => boolean } | undefined;
  const record =
    (name: keyof SplashSurface) =>
    (...args: unknown[]): boolean => {
      const call = { name, args, dip: director?.dipOpacity ?? 0 };
      calls.push(call);
      if (failing?.name === name && failing.when(call)) throw new Error(`${name} failed`);
      return false;
    };
  const names: (keyof SplashSurface)[] = [
    'showSplash',
    'addSector',
    'placeEntity',
    'removeEntity',
    'updatePosition',
    'updateGait',
    'updateCondition',
    'showBlow',
    'showRaising',
    'showSpeechBubble',
    'setClock',
    'frameShot',
    'holdBeside',
  ];
  const surface = {
    ...Object.fromEntries(names.map((name) => [name, record(name)])),
    isSettled: (sectors?: readonly string[]) => scene.settled && ![...scene.unpainted].some((name) => sectors?.includes(name) ?? true),
    awaitsModels: () => scene.loading,
    framesSector: (sector: SectorView, sweep: ViewSweep) => scene.frames(sector, sweep),
  } as unknown as SplashSurface;
  return {
    surface,
    calls,
    scene,
    watch: (watched) => {
      director = watched;
    },
    fail: (name, when) => {
      failing = { name, when };
    },
  };
}

function directing(reel: readonly SplashShot[], reducedMotion = false) {
  const rig = recordingSurface();
  const session = { attached: false };
  const director = new SplashDirector(rig.surface, registry, () => 0, { reducedMotion, attached: () => session.attached, reel });
  rig.watch(director);
  director.setViewport(VIEWPORT.width, VIEWPORT.height);
  const step = (seconds: number): void => {
    for (let elapsed = 0; elapsed < seconds - 1e-9; elapsed += FRAME) director.update(FRAME);
  };
  const named = (name: keyof SplashSurface): Call[] => rig.calls.filter((call) => call.name === name);
  return { ...rig, director, session, step, named };
}

const WALKER = 'splash:walker';
const STROLLER = 'splash:stroller';
const NEWCOMER = 'splash:newcomer';
const TUNIC: Outfit = [{ slot: 'chest', baseId: 'tunic', tier: 1 }];
const WALKER_PATH: Point[] = [
  { x: 20, z: 22 },
  { x: 21, z: 22 },
];

/** Two outdoor shots and an indoor one. The walker walks on into the second shot; the stroller is left behind in the first. */
const REEL: SplashShot[] = [
  {
    id: 'first',
    space: 'outdoors',
    seconds: 6,
    hour: 10,
    camera: { kind: 'subject', subject: WALKER, side: 'left', drop: 0.4, scale: { from: 6, to: 6 }, span: 0 },
    actors: [
      {
        kind: 'peer',
        id: WALKER,
        name: 'Walker',
        people: 'vigils',
        outfit: TUNIC,
        at: { x: 18, z: 22 },
        facing: 90,
        gait: 'walk',
        path: WALKER_PATH.slice(0, 1),
      },
      { kind: 'peer', id: STROLLER, name: 'Stroller', people: 'sopors', outfit: TUNIC, at: { x: 22, z: 24 }, facing: 0, gait: 'walk', path: [] },
    ],
    beats: [],
  },
  {
    id: 'second',
    space: 'outdoors',
    seconds: 6,
    hour: 12,
    camera: { kind: 'area', from: { point: { x: 20, z: 20 }, scale: 7 }, to: { point: { x: 21, z: 20 }, scale: 7 }, across: 30 },
    actors: [
      { kind: 'carried', id: WALKER, path: WALKER_PATH.slice(1) },
      { kind: 'peer', id: NEWCOMER, name: 'Newcomer', people: 'vigils', outfit: TUNIC, at: { x: 19, z: 24 }, facing: 0, gait: 'walk', path: [] },
    ],
    beats: [],
  },
  {
    id: 'indoors',
    space: 'EdariaInn',
    seconds: 6,
    hour: 12,
    camera: { kind: 'area', from: { point: { x: 2.5, z: 2.5 }, scale: 5 }, to: { point: { x: 2.5, z: 2.5 }, scale: 5 }, across: 30 },
    actors: [{ kind: 'npcs', sector: 'EdariaInn' }],
    beats: [],
  },
];

/** A dreamer who falls, then lies there while a Healer raises them. */
const RAISE_REEL: SplashShot[] = [
  {
    id: 'fall',
    space: 'outdoors',
    seconds: 6,
    hour: 13,
    camera: { kind: 'subject', subject: WALKER, side: 'left', drop: 0.4, scale: { from: 5.5, to: 5.5 }, span: 0 },
    actors: [
      { kind: 'peer', id: WALKER, name: 'Walker', people: 'vigils', outfit: TUNIC, at: { x: 18, z: 22 }, facing: 90, gait: 'walk', path: [{ x: 19, z: 22 }] },
    ],
    beats: [{ at: 2, kind: 'condition', id: WALKER, condition: 'fallen' }],
  },
  {
    id: 'raise',
    space: 'outdoors',
    seconds: 8,
    hour: 13,
    camera: { kind: 'subject', subject: WALKER, side: 'left', drop: 0.4, scale: { from: 5.5, to: 5.5 }, span: 0 },
    actors: [
      { kind: 'carried', id: WALKER, path: [] },
      {
        kind: 'peer',
        id: NEWCOMER,
        name: 'Healer',
        people: 'vigils',
        outfit: TUNIC,
        at: { x: 21, z: 23 },
        facing: 270,
        gait: 'walk',
        path: [{ x: 19.6, z: 22.5 }],
        faces: WALKER,
      },
    ],
    beats: [
      { at: 1.5, kind: 'raise', target: WALKER, raise: { progress: 0, seconds: 5 } },
      { at: 6.5, kind: 'condition', id: WALKER, condition: 'hale' },
      { at: 6.5, kind: 'raise', target: WALKER, raise: undefined },
    ],
  },
];

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the splash director', () => {
  it('stages the first shot on its first frame, framing its subject beside the card for the viewport', () => {
    const d = directing(REEL);
    d.director.update(FRAME);

    expect(d.calls[0]?.name).toBe('showSplash');
    expect(d.named('addSector').map((call) => (call.args[0] as { name: string }).name)).toEqual([
      'AestasHeart',
      'AutumnWood',
      'BeeFields',
      'BlossomMeadow',
      'BlossomWood',
      'Desert',
      'EarlySummer',
      'EdariaSquare',
      'Graveyard',
      'Hive',
      'Jungle',
      'LionDen',
      'NorthMeadow',
      'NorthWood',
      'Oasis',
      'Orchards',
      'OvergrownRuin',
      'PirateShore',
      'PoppyMeadow',
      'Savanna',
      'SunkenTemple',
      'ThawRivers',
      'TrollVillage',
      'VersHeart',
      'Wastes',
      'WestMeadow',
      'WheatFields',
    ]);
    expect(d.named('placeEntity').map((call) => [(call.args[0] as ClientEntity).id, (call.args[0] as ClientEntity).condition])).toEqual([
      [WALKER, 'hale'],
      [STROLLER, 'hale'],
    ]);
    expect(d.named('frameShot')[0]?.args).toEqual([shotFocus({ x: 18, z: 22 }, 'left', 0.4, 6, VIEWPORT), 6]);
    expect(d.director.currentShotId).toBe('first');

    d.calls.length = 0;
    d.director.setViewport(2560, 1080);
    d.director.update(FRAME);
    const [focus] = d.named('frameShot')[0]!.args as [Point];
    expect(focus).not.toEqual(shotFocus({ x: 18, z: 22 }, 'left', 0.4, 6, VIEWPORT));
  });

  it("places each dreamer in their people's body, dressed in what they wear", () => {
    const d = directing(REEL);
    d.director.update(FRAME);

    expect(
      d.named('placeEntity').map((call) => {
        const entity = call.args[0] as ClientEntity;
        return [entity.id, entity.people, entity.characterModelId, entity.outfit];
      }),
    ).toEqual([
      [WALKER, 'vigils', peopleBody(registry, 'vigils'), TUNIC],
      [STROLLER, 'sopors', peopleBody(registry, 'sopors'), TUNIC],
    ]);
  });

  it('cuts to the next shot only at full dark, keeping the space and the figure it carries over', () => {
    const d = directing(REEL);
    d.director.update(FRAME);
    d.calls.length = 0;
    const dips: number[] = [];
    while (d.director.currentShotId === 'first') {
      d.director.update(FRAME);
      dips.push(d.director.dipOpacity);
    }
    d.step(0.3);

    expect(Math.max(...dips)).toBe(1);
    expect(d.director.dipOpacity).toBe(0);
    expect(d.named('showSplash')).toEqual([]);
    expect(d.named('addSector')).toEqual([]);
    const staging = d.calls.filter((call) => call.name === 'placeEntity' || call.name === 'removeEntity');
    expect(staging.map((call) => [call.name, call.args[0] as string | ClientEntity].map((part) => (typeof part === 'string' ? part : part.id)))).toEqual([
      ['removeEntity', STROLLER],
      ['placeEntity', NEWCOMER],
    ]);
    expect(staging.every((call) => call.dip === 1)).toBe(true);
  });

  it('holds a world staged afresh in the dark, its shot waiting, until the scene settles, then fades it in', () => {
    const d = directing(REEL);
    d.scene.settled = false;
    d.step(1);
    expect(d.director.dipOpacity).toBe(1);
    expect(d.named('updatePosition')).toEqual([]);

    d.scene.settled = true;
    d.director.update(FRAME);
    expect(d.director.dipOpacity).toBeGreaterThan(0);
    d.step(0.3);
    expect(d.director.dipOpacity).toBe(0);
    expect(d.named('updatePosition').length).toBeGreaterThan(0);
  });

  it('holds the cut to another space in the dark until the scene settles', () => {
    const d = directing(REEL);
    while (d.director.currentShotId !== 'indoors') d.director.update(FRAME);
    d.scene.settled = false;
    d.director.update(FRAME);
    d.step(1);
    expect(d.director.dipOpacity).toBe(1);

    d.scene.settled = true;
    d.step(0.3);
    expect(d.director.dipOpacity).toBe(0);
  });

  /** The scene reports unsettled from the dip's rise, so it is still dressing the newcomer as the cut places them. */
  function cutWhileDressing(): ReturnType<typeof directing> {
    const d = directing(REEL);
    d.step(5.8);
    d.scene.settled = false;
    while (d.director.currentShotId === 'first') d.director.update(FRAME);
    d.calls.length = 0;
    return d;
  }

  it('holds a cut that places a dreamer in the same space in the dark, its shot waiting, until the scene settles', () => {
    const d = cutWhileDressing();
    d.step(1);
    expect(d.director.dipOpacity).toBe(1);
    expect(d.named('updatePosition')).toEqual([]);

    d.scene.settled = true;
    d.step(0.3);
    expect(d.director.dipOpacity).toBe(0);
  });

  it('plays a cut whose dreamer never finishes dressing after three seconds in the dark', () => {
    const d = cutWhileDressing();
    d.step(2.9);
    expect(d.director.dipOpacity).toBe(1);
    d.step(0.4);
    expect(d.director.dipOpacity).toBe(0);
  });

  it('has a figure carried over go at the gait it goes on at', () => {
    const d = directing(SPLASH_REEL.filter((shot) => shot.id === 'follow-nightmare' || shot.id === 'combat'));
    while (d.director.currentShotId !== 'combat') d.director.update(FRAME);
    const wolves = d.named('placeEntity').flatMap((call) => ((call.args[0] as ClientEntity).kind === 'monster' ? [(call.args[0] as ClientEntity).id] : []));
    expect(wolves).toHaveLength(3);
    expect(d.named('updateGait').map((call) => call.args)).toEqual(wolves.map((id) => [id, 'run']));
  });

  it('places the people of a room on their seats, which the scene has as it empties for them', () => {
    const d = directing(REEL);
    while (d.director.currentShotId !== 'indoors') d.director.update(FRAME);
    const casus = d
      .named('placeEntity')
      .map((call) => call.args[0] as ClientEntity)
      .find((entity) => entity.id === 'npc:EdariaInn/casus')!;
    const seats = d.named('showSplash').at(-1)!.args[0] as PlacedSeat[];
    expect(casus.posture).toEqual({ pose: 'seated', seat: seatAt(seats, casus.position)!.ref });
  });

  it('stages a room with the doors of it that open to the outdoors', () => {
    const d = directing(REEL);
    while (d.director.currentShotId !== 'indoors') d.director.update(FRAME);

    const [view, outdoorDoorIds] = d.named('addSector').at(-1)!.args as [{ name: string }, string[]];
    expect([view.name, outdoorDoorIds]).toEqual(['EdariaInn', ['exit']]);
  });

  it('plays a world that never settles after three seconds in the dark', () => {
    const d = directing(REEL);
    d.scene.settled = false;
    d.step(2.9);
    expect(d.director.dipOpacity).toBe(1);
    d.step(0.4);
    expect(d.director.dipOpacity).toBe(0);
  });

  it('waits in the dark for the models of a shot however long they take, and three seconds more for the rest', () => {
    const d = directing(REEL);
    d.scene.settled = false;
    d.scene.loading = true;
    d.step(20);
    expect([d.director.currentShotId, d.director.dipOpacity]).toEqual(['first', 1]);

    d.scene.loading = false;
    d.step(2.9);
    expect(d.director.dipOpacity).toBe(1);
    d.step(0.4);
    expect(d.director.dipOpacity).toBe(0);
  });

  it('plays the reel from its first shot again after its last', () => {
    const d = directing(REEL);
    const seen: (string | undefined)[] = [];
    for (let frame = 0; frame < 20 / FRAME; frame += 1) {
      d.director.update(FRAME);
      if (seen.at(-1) !== d.director.currentShotId) seen.push(d.director.currentShotId);
    }
    expect(seen).toEqual(['first', 'second', 'indoors', 'first']);
  });

  it('dips between every two shots of the committed reel but runs from its last into its first, at the same hour and framing, whoever stands there staying', () => {
    const d = directing(SPLASH_REEL);
    d.director.update(FRAME);
    const last = (name: keyof SplashSurface): unknown[] => d.named(name).at(-1)!.args;
    const cuts: { into: string | undefined; dip: number }[] = [];
    let shot = d.director.currentShotId;
    let before = { clock: 0, framing: last('frameShot'), dip: 0 };
    while (cuts.length < SPLASH_REEL.length) {
      before = { clock: last('setClock')[0] as number, framing: last('frameShot'), dip: d.director.dipOpacity };
      d.calls.length = 0;
      d.director.update(FRAME);
      if (d.director.currentShotId === shot) continue;
      shot = d.director.currentShotId;
      cuts.push({ into: shot, dip: Math.max(d.director.dipOpacity, before.dip) });
      if (cuts.length < SPLASH_REEL.length) expect(d.director.dipOpacity, `the cut into ${shot} is dark`).toBe(1);
    }
    expect(cuts.at(-1)).toEqual({ into: SPLASH_REEL[0]!.id, dip: 0 });
    expect(d.named('showSplash')).toEqual([]);
    const placed = d.named('placeEntity').map((call) => (call.args[0] as ClientEntity).kind);
    expect(placed).toEqual(['peer', 'peer', 'peer']);
    expect(d.named('removeEntity')).toEqual([]);

    const hourOfDay = (worldSeconds: number): number => (worldSeconds % 86_400) / 3600;
    const [focus, scale] = before.framing as [Point, number];
    const [openingFocus, openingScale] = last('frameShot') as [Point, number];
    expect(hourOfDay(last('setClock')[0] as number)).toBeCloseTo(hourOfDay(before.clock), 1);
    expect([openingFocus.x, openingFocus.z, openingScale].map((each) => each.toFixed(2))).toEqual([focus.x, focus.z, scale].map((each) => each.toFixed(2)));
    d.step(1);
    expect(d.director.dipOpacity).toBe(0);
  });

  it('holds the first shot with a still camera under reduced motion, its figures walking to the end of their paths', () => {
    const d = directing(REEL, true);
    const dips: number[] = [];
    for (let frame = 0; frame < 20 / FRAME; frame += 1) {
      d.director.update(FRAME);
      dips.push(d.director.dipOpacity);
      expect(d.director.currentShotId).toBe('first');
    }
    expect(Math.max(...dips)).toBe(0);
    expect(new Set(d.named('frameShot').map((call) => JSON.stringify(call.args)))).toHaveLength(1);
    expect(d.named('updatePosition').at(-1)?.args.slice(0, 2)).toEqual([WALKER, WALKER_PATH[0]]);
  });

  it('stops when a session attaches, and stages the first shot afresh only once restarted', () => {
    const d = directing(REEL);
    d.step(5.9);
    expect(d.director.dipOpacity).toBeGreaterThan(0);
    d.calls.length = 0;

    d.session.attached = true;
    d.director.update(FRAME);
    expect(d.calls).toEqual([]);
    expect(d.director.dipOpacity).toBe(0);
    expect(d.director.currentShotId).toBeUndefined();
    d.step(1);
    expect(d.calls).toEqual([]);

    d.session.attached = false;
    d.director.restart();
    d.director.update(FRAME);
    expect(d.calls[0]?.name).toBe('showSplash');
    expect(d.named('addSector')).toHaveLength(27);
    expect(d.director.currentShotId).toBe('first');
    expect(d.director.dipOpacity).toBe(0);
  });

  it('falls back to the empty splash and keeps still when staging throws, until restarted', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const d = directing([REEL[2]!, REEL[0]!]);
    d.director.update(FRAME);
    let sectorsAtCut = 0;
    d.fail('addSector', (call) => call.dip === 1 && (sectorsAtCut += 1) === 2);
    d.step(6.2);

    expect(error).toHaveBeenCalledTimes(1);
    expect(d.calls.at(-1)?.name).toBe('showSplash');
    expect(d.director.dipOpacity).toBe(0);
    d.calls.length = 0;
    for (let frame = 0; frame < 100; frame += 1) d.director.update(FRAME);
    expect(d.calls).toEqual([]);
    expect(error).toHaveBeenCalledTimes(1);

    d.director.restart();
    d.director.update(FRAME);
    expect(d.named('showSplash')).toHaveLength(1);
    expect(d.director.currentShotId).toBe('indoors');
  });

  /** Pugnax in his hall, greeting a dreamer as the committed sector scripts him. */
  function greeted(): SpeechBubbleRequest {
    const d = directing([
      {
        id: 'greeting',
        space: 'EdariaFighterHall',
        seconds: 6,
        hour: 12,
        camera: { kind: 'subject', subject: 'npc:EdariaFighterHall/pugnax', side: 'right', drop: 0.5, scale: { from: 5.5, to: 5.5 }, span: 0 },
        actors: [{ kind: 'npcs', sector: 'EdariaFighterHall' }],
        beats: [{ at: 1, kind: 'greeting', npc: 'npc:EdariaFighterHall/pugnax', listener: 'Mira' }],
      },
    ]);
    d.step(1.5);
    return d.named('showSpeechBubble')[0]?.args[0] as SpeechBubbleRequest;
  }

  it("greets with the NPC's own greeting, said to the dreamer who came near, for as long as it takes to read", () => {
    const pugnax = committedSectors()
      .find((sector) => sector.name === 'EdariaFighterHall')!
      .npcs.find((npc) => npc.id === 'pugnax')!;
    const bubble = greeted();
    expect(bubble.entityId).toBe('npc:EdariaFighterHall/pugnax');
    const line = dialogLine(pugnax.greeting!, 'Mira');
    expect(bubble.lines.join(' ')).toBe(line);
    expect(bubble.lifetimeMs).toBe(speechReadSeconds(line) * 1000);
  });

  it('greets in the language the page reads in', () => {
    setLocale('de');
    try {
      expect(greeted().lines.join(' ')).toBe('Na, Mira? Halt dich gerade, wenn du mit mir sprichst.');
    } finally {
      setLocale('en');
    }
  });

  /** The scene runs the clock on by itself, so a shot set only once would drift out of daylight. */
  it('lights a shot at its hour on every frame', () => {
    const d = directing(REEL);
    d.step(2);
    expect(d.named('setClock').length).toBeGreaterThanOrEqual(2 / FRAME - 1);
    expect(new Set(d.named('setClock').map((call) => call.args[0]))).toEqual(new Set([10 * 3600]));
  });

  it('plays the shot again from its start out of the dark when the tab comes back, and never moves a fallen body', () => {
    const d = directing(RAISE_REEL);
    d.step(6 + 3);
    expect(d.director.currentShotId).toBe('raise');
    const raises = (): (RaiseProgress | undefined)[] => d.named('showRaising').map((call) => call.args[1] as RaiseProgress | undefined);
    expect(raises()).toEqual([{ progress: 0, seconds: 5 }]);

    d.director.replayShot();
    expect(d.director.dipOpacity).toBe(1);
    d.step(0.3);
    expect(d.director.dipOpacity).toBe(0);
    d.step(1.5);
    expect(raises()).toEqual([{ progress: 0, seconds: 5 }, undefined, { progress: 0, seconds: 5 }]);

    const fell = d.calls.findIndex((call) => call.name === 'updateCondition' && call.args[0] === WALKER && call.args[1] === 'fallen');
    expect(fell).toBeGreaterThan(-1);
    expect(d.calls.slice(fell).some((call) => call.name === 'updatePosition' && call.args[0] === WALKER)).toBe(false);
  });

  it("restores each figure's opening condition when it plays the shot again", () => {
    const d = directing(RAISE_REEL);
    d.step(6 + 7);
    expect(d.named('updateCondition').at(-1)?.args).toEqual([WALKER, 'hale']);
    d.calls.length = 0;

    d.director.replayShot();

    expect(d.named('updateCondition').map((call) => call.args)).toEqual([[WALKER, 'fallen']]);
  });

  it('shows the first shot without a fade under reduced motion once the scene settles', () => {
    const d = directing(REEL, true);
    d.scene.settled = false;
    d.step(1);
    expect(d.director.dipOpacity).toBe(1);

    d.scene.settled = true;
    d.director.update(FRAME);
    expect(d.director.dipOpacity).toBe(0);
  });

  it('keeps a reduced-motion world dark through a replay while it settles', () => {
    const d = directing(REEL, true);
    d.scene.settled = false;
    d.step(1);
    d.director.replayShot();
    expect(d.director.dipOpacity).toBe(1);

    d.scene.settled = true;
    d.director.update(FRAME);
    expect(d.director.dipOpacity).toBe(0);
  });

  it('plays the shot again without a dip under reduced motion', () => {
    const d = directing(REEL, true);
    d.step(3);
    d.calls.length = 0;

    d.director.replayShot();
    expect(d.named('updatePosition').map((call) => call.args.slice(0, 2))).toContainEqual([WALKER, { x: 18, z: 22 }]);
    expect(d.director.dipOpacity).toBe(0);
    d.step(1);
    expect(d.director.dipOpacity).toBe(0);
    expect(d.director.currentShotId).toBe('first');
  });

  /** A hidden tab draws no frames, so a session can attach with nothing to halt the reel before the tab returns. */
  it('leaves the scene alone when the tab comes back after a session attached', () => {
    const d = directing(REEL);
    d.step(3);
    expect(d.director.currentShotId).toBe('first');
    d.session.attached = true;
    d.calls.length = 0;

    d.director.replayShot();

    expect(d.calls).toEqual([]);
    expect(d.director.currentShotId).toBeUndefined();
  });
});

/** A shot of `seconds` held still on `point` of `space` at noon, with nobody in it. */
function stillShot(id: string, space: string, point: Point): SplashShot {
  return { id, space, seconds: 6, hour: 12, camera: { kind: 'area', from: { point, scale: 5 }, to: { point, scale: 5 }, across: 30 }, actors: [], beats: [] };
}

/** Two shots in the square and the North Wood, one in a room, then one in the West Meadow, whose space runs on round the reel's end into the first two. */
const ACROSS: SplashShot[] = [
  stillShot('square', 'outdoors', { x: 20.5, z: 20.5 }),
  stillShot('wood', 'outdoors', { x: 20.5, z: -46 }),
  stillShot('indoors', 'EdariaInn', { x: 2.5, z: 2.5 }),
  stillShot('meadow', 'outdoors', { x: -15, z: 20.5 }),
];

describe('the sectors a space is staged with', () => {
  /** A scene that frames the sector a sweep's focus stands in at its start, and none round it. */
  const standingIn = (sector: SectorView, sweep: ViewSweep): boolean => sweep.legs.some((leg) => rectContains(sectorRect(sector), leg.from));
  const names = (calls: Call[]): string[] => calls.map((call) => (call.args[0] as SectorView).name);

  it('draws the sectors every shot in the space frames, holds those touching them undrawn, and waits on each shot for its own', () => {
    const d = directing(ACROSS);
    d.scene.frames = standingIn;
    d.scene.unpainted.add('NorthWood');
    d.director.update(FRAME);
    expect(names(d.named('addSector'))).toEqual(['EdariaSquare', 'NorthWood']);
    expect(names(d.named('holdBeside'))).toEqual(['BlossomMeadow', 'EarlySummer', 'NorthMeadow', 'PoppyMeadow', 'WestMeadow']);

    // The square is painted, so its shot plays while the North Wood's ground is still to paint.
    d.step(0.3);
    expect(d.director.dipOpacity).toBe(0);
    while (d.director.currentShotId === 'square') d.director.update(FRAME);
    d.step(1);
    expect([d.director.currentShotId, d.director.dipOpacity]).toEqual(['wood', 1]);
    d.scene.unpainted.clear();
    d.step(0.3);
    expect(d.director.dipOpacity).toBe(0);

    d.calls.length = 0;
    while (d.director.currentShotId !== 'meadow') d.director.update(FRAME);
    expect(names(d.named('addSector'))).toEqual(['EdariaInn', 'EdariaSquare', 'NorthWood', 'WestMeadow']);
    d.calls.length = 0;
    while (d.director.currentShotId === 'meadow') d.director.update(FRAME);
    expect([d.director.currentShotId, d.named('showSplash'), d.named('addSector')]).toEqual(['square', [], []]);
  });

  it('draws what a wider window frames as it widens, holding the sectors touching it that were held no more', () => {
    const d = directing(ACROSS);
    d.scene.frames = (sector, sweep) => sector.name === 'EdariaSquare' || (sweep.aspect > 2 && sector.name === 'BlossomMeadow');
    d.director.update(FRAME);
    d.calls.length = 0;

    d.director.setViewport(2560, 1080);
    expect([d.named('showSplash'), names(d.named('addSector')), names(d.named('holdBeside'))]).toEqual([
      [],
      ['BlossomMeadow'],
      ['BeeFields', 'BlossomWood', 'Hive'],
    ]);
  });

  it("shows a first shot of one sector of a real scene once that sector's ground is painted, asking for no other", () => {
    const held = heldJobs(rasterizeGround);
    // Every model measured as reaching nowhere, so a sector reaches as far as its ground.
    const assets = stubModelAssets({ prototypeMeshes: () => [] });
    const scene = new WorldScene(assets, registry, VIEWPORT.width / VIEWPORT.height, false, () => 0, { rasterize: held.run });
    scene.setViewportSize(VIEWPORT.width, VIEWPORT.height);
    const director = new SplashDirector(scene, registry, () => 0, { reducedMotion: false, attached: () => false, reel: [ACROSS[0]!] });
    director.setViewport(VIEWPORT.width, VIEWPORT.height);
    const renderer = recordingRenderer();
    const frame = (): void => {
      director.update(FRAME);
      scene.tick(FRAME);
      scene.drawCaptures(renderer);
    };

    for (let frames = 0; frames < 10; frames += 1) frame();
    expect(director.dipOpacity).toBe(1);
    expect(held.jobs.map((job) => [job.inputs.sector.name, job.inputs.neighbors.map((neighbor) => neighbor.name)])).toEqual([
      ['EdariaSquare', ['BlossomMeadow', 'EarlySummer', 'NorthMeadow', 'PoppyMeadow', 'WestMeadow']],
    ]);

    held.release();
    for (let frames = 0; frames < 0.3 / FRAME; frames += 1) frame();
    expect(director.dipOpacity).toBe(0);
  });
});
