import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OUTDOOR_SPACE_ID } from '@somnio/core';
import type { Point } from '@somnio/core';
import { SOMNIO_PROTOCOL_CONSTANTS, encodeSomnioMessage } from '@somnio/protocol';
import type { SomnioMessage } from '@somnio/protocol';
import type { ClientEffect, ClientEntity } from '@/client';
import { setLocale } from '@/i18n';
import type { WorldScene } from '@/scene/worldScene';
import { AppShell } from '@/ui';
import { element, isHidden } from '@/ui/dom';
import { NearbyFrames } from '@/ui/nearbyFrames';
import { outdoorSector } from '../../core/test/support/worldFixture.ts';
import { fakeSocketFactory } from './helpers/fakeSocket';
import { recordedContexts } from './helpers/mapState';
import { recordCanvases } from './helpers/recordedCanvases';
import { recordingRenderer } from './helpers/recordingRenderer';
import { expectSameElements } from './helpers/sameElements';
import { ownShell } from './helpers/shells';
import { clientEntity, enterSpaceFrame, entityFrame, outfit, sectorFrame } from './helpers/worldFixture';

const PLAYER: Point = { x: 100, z: 50 };
const RENEWING: ClientEffect[] = [{ effectId: 'renewing', endsAtMs: 9000 }];
const OPEN = 'somnio.nearby.open';

beforeEach(() => setLocale('en'));

afterEach(() => {
  localStorage.clear();
  document.body.replaceChildren();
});

/** The frames in the document, fed dreamers near the player by name, in the fields until `sector` says otherwise. */
function rig(coarse = false) {
  const pressed: string[] = [];
  const frames = new NearbyFrames((entityId) => pressed.push(entityId), coarse);
  document.body.append(frames.root);
  let now = 0;
  const crowd = new Map<string, { entity: ClientEntity; health: number; effects: readonly ClientEffect[] }>();
  const at = { sector: 'NorthMeadow', spaceId: OUTDOOR_SPACE_ID, target: undefined as string | undefined };
  const come = (id: string, change: Partial<ClientEntity> = {}, health = 1, effects: readonly ClientEffect[] = []): void =>
    void crowd.set(id, { entity: clientEntity({ id, kind: 'peer', name: id, level: 5, position: PLAYER, ...change }), health, effects });
  const follow = (elapsedMs = 100): void => {
    now += elapsedMs;
    const dreamers = new Map([...crowd].map(([id, { entity }]) => [id, entity.position]));
    frames.follow({ from: PLAYER, ...at, dreamers, framed: (id) => crowd.get(id)! }, { height: 900, shadeShown: false, listRoom: 600 }, now);
  };
  const stand = (sector: string): void => {
    at.sector = sector;
    follow();
  };
  const head = frames.root.querySelector<HTMLButtonElement>('.hud-nearby__head')!;
  const $$ = <T extends Element = HTMLElement>(selector: string): T[] => [...frames.root.querySelectorAll<T>(selector)];
  /** Who stands in the places, in order, an empty one left blank. */
  const places = (): (string | null)[] => $$('.hud-nearby__one').map((frame) => (frame.inert ? '' : frame.querySelector('.hud-nearby__name')!.textContent));
  const folded = (): boolean => head.getAttribute('aria-expanded') === 'false' && frames.root.classList.contains('hud-nearby--folded');
  return { frames, pressed, crowd, at, come, follow, stand, head, $$, places, folded, size: () => frames.root.dataset['size'] };
}

describe('the list of dreamers near the player', () => {
  it('is folded at first under its count, opened by its heading, and kept open per browser', () => {
    const r = rig();
    r.follow();
    expect(isHidden(r.frames.root)).toBe(true);
    r.come('Mira');
    r.come('Joris');
    r.follow();
    expect([isHidden(r.frames.root), r.folded(), r.head.textContent]).toEqual([false, true, 'Nearby2']);

    r.head.click();
    r.follow();
    expect([r.folded(), r.places()]).toEqual([false, ['Mira', 'Joris']]);
    expect(rig().folded()).toBe(false);
    r.head.click();
    expect([r.folded(), rig().folded()]).toEqual([true, true]);
  });

  it('folds as the player comes into Edaria or straight into one of its rooms, and is open again outside only if it was', () => {
    const r = rig();
    r.come('Mira');
    r.follow();
    r.head.click();
    for (const inTown of ['EdariaSquare', 'EdariaInn']) {
      r.stand(inTown);
      expect(r.folded(), inTown).toBe(true);
      r.stand('BlossomMeadow');
      expect(r.folded(), inTown).toBe(false);
    }
    // A room of another land is no part of town.
    r.stand('PomariasPress');
    expect(r.folded()).toBe(false);

    r.head.click();
    r.stand('EdariaSquare');
    r.stand('BlossomMeadow');
    expect(r.folded()).toBe(true);
  });

  it('stays open through a door, which packs those still near, while a walk into the next land outdoors packs nobody', () => {
    const r = rig();
    r.come('Mira');
    r.come('Joris');
    r.follow();
    r.head.click();
    r.crowd.delete('Mira');
    r.stand('BlossomMeadow');
    expect([r.folded(), r.places()]).toEqual([false, ['', 'Joris']]);
    r.at.spaceId = 'PomariasPress';
    r.stand('PomariasPress');
    expect([r.folded(), r.places()]).toEqual([false, ['Joris']]);
  });

  it('stays open through the doors of town once opened there, which changes nothing that is kept', () => {
    const r = rig();
    r.come('Mira');
    r.stand('EdariaSquare');
    r.head.click();
    for (const sector of ['EdariaInn', 'EdariaSquare', 'EdariaLibrary']) {
      r.stand(sector);
      expect(r.folded(), sector).toBe(false);
    }
    expect(localStorage.getItem(OPEN)).toBeNull();
    r.stand('EdariaSquare');
    r.stand('NorthMeadow');
    expect(r.folded()).toBe(true);
    r.stand('EdariaSquare');
    expect(r.folded()).toBe(true);
  });

  describe('in a browser whose storage throws', () => {
    const blocked = (): never => {
      throw new DOMException('Denied', 'SecurityError');
    };

    it.each<[string, () => void]>([
      ['as it is asked for', () => void vi.spyOn(globalThis, 'localStorage', 'get').mockImplementation(blocked)],
      ['on a read', () => vi.stubGlobal('localStorage', { getItem: blocked, setItem: () => undefined, removeItem: () => undefined })],
      ['on a write', () => vi.stubGlobal('localStorage', { getItem: () => null, setItem: blocked, removeItem: blocked })],
    ])('is folded at first, and opens and folds for this page, %s', (_, block) => {
      try {
        block();
        const r = rig();
        r.come('Mira');
        r.follow();
        const folds = [r.folded()];
        for (let press = 0; press < 2; press += 1) {
          r.head.click();
          folds.push(r.folded());
        }
        expect(folds).toEqual([true, false, true]);
      } finally {
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
      }
    });
  });

  it('starts over folded in town for the next dreamer played', () => {
    const r = rig();
    r.come('Mira');
    r.stand('EdariaSquare');
    r.head.click();
    r.frames.forget();
    expect([isHidden(r.frames.root), r.places()]).toEqual([true, []]);
    r.follow();
    expect([isHidden(r.frames.root), r.folded(), r.head.textContent]).toEqual([false, true, 'Nearby1']);
  });
});

describe("a dreamer's frame", () => {
  function opened(coarse = false) {
    const r = rig(coarse);
    r.head.click();
    return r;
  }

  it('says their name, exact Health in the color of its band, and level, and lights as the target', () => {
    const r = opened();
    r.come('Mira', { level: 7 }, 0.18);
    r.come('Joris', { level: undefined, condition: 'fallen' }, 0);
    r.at.target = 'Mira';
    r.follow();
    const said = (frame: Element) => [
      frame.querySelector('.hud-nearby__name')!.textContent,
      frame.querySelector('.hud-level-chip:not(.hidden)')?.textContent,
      frame.querySelector('.hud-bar')!.getAttribute('aria-label'),
      frame.querySelector<HTMLElement>('.hud-bar')!.dataset['band'],
      frame.getAttribute('aria-pressed'),
    ];
    expect(r.$$('.hud-nearby__one').map(said)).toEqual([
      ['Mira', '7', 'Health 18%', 'failing', 'true'],
      ['Joris', undefined, 'Health 0%', 'fallen', 'false'],
    ]);
  });

  it('keeps its element as their Health and their place in a larger crowd change, and a press targets them', () => {
    const r = opened();
    for (const id of ['a', 'b', 'c']) r.come(id);
    r.follow();
    const [, b, c] = r.$$<HTMLButtonElement>('.hud-nearby__one');
    r.crowd.delete('a');
    r.come('c', {}, 0.5);
    r.follow();
    expect(r.places()).toEqual(['', 'b', 'c']);
    expectSameElements(r.$$('.hud-nearby__one').slice(1), [b!, c!]);

    // One too many for the portraits packs everyone in order.
    for (const id of ['d', 'e', 'f', 'g']) r.come(id);
    r.follow();
    expect([r.size(), r.places()]).toEqual(['bar', ['b', 'c', 'e', 'f', 'g', 'd'].sort()]);
    expect(r.$$('.hud-nearby__one')).toContain(b);
    b!.click();
    expect(r.pressed).toEqual(['b']);
  });

  it('shows the effects of up to eight, with the seconds each has left', () => {
    const r = opened();
    for (let index = 0; index < 8; index += 1) r.come(`d${index}`, {}, 1, RENEWING);
    r.follow();
    expect([r.size(), r.$$('.hud-effect').length, r.$$('.hud-effect__seconds')[0]!.textContent]).toEqual(['bar', 8, '9s']);
    r.follow(3000);
    expect(r.$$('.hud-effect__seconds')[0]!.textContent).toBe('6s');
  });

  it("is a tile without effects on a finger's layout, however few there are", () => {
    const finger = opened(true);
    finger.come('Mira', {}, 1, RENEWING);
    finger.follow();
    expect([finger.size(), finger.places(), finger.$$('.hud-effects')]).toEqual(['tile', ['Mira'], []]);
  });

  it('counts those there is no room for under the list', () => {
    const r = opened(true);
    for (let index = 0; index < 17; index += 1) r.come(`d${index}`);
    r.follow();
    const more = r.$$('.hud-nearby__more')[0]!;
    expect([r.places().length, r.head.textContent, more.textContent, isHidden(more)]).toEqual([15, 'Nearby17', '+2 more', false]);
  });
});

describe('the still in a ring', () => {
  const CANVAS = Object.assign(document.createElement('canvas'), { width: 800, height: 600 });
  const RECT = { x: 40, y: 500, width: 80, height: 80 };
  /** Every body drawn, with its head up. */
  const STANDING = { isBodyDrawn: () => true, holdsHeadUp: () => true };
  /** What each still copied, onto a stand-in for the context happy-dom has none of. */
  let copies: unknown[][];
  /** Whether a still's canvas gives the context to copy with. */
  let canCopy: boolean;

  beforeEach(() => {
    copies = [];
    canCopy = true;
    const context = { drawImage: (...copied: unknown[]) => copies.push(copied) };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => (canCopy ? context : null) as never);
  });

  afterEach(() => vi.restoreAllMocks());

  it('is due once the dreamer is drawn, one at a time, and again once a change of outfit is', () => {
    const r = rig();
    r.head.click();
    r.come('Mira', { outfit: outfit({ chest: 'tunic' }) });
    r.come('Joris', { outfit: [] });
    r.follow();
    const drawn = new Set<string>();
    const due = () => r.frames.stillDue({ ...STANDING, isBodyDrawn: (id) => drawn.has(id) });
    // A body that failed to load, or is still to come, is not drawn, and the next in line does not wait for it.
    expect(due()).toBeUndefined();
    drawn.add('Joris');
    expect(due()?.entityId).toBe('Joris');
    due()!.keepStill(CANVAS, RECT, true);
    expect(due()).toBeUndefined();
    drawn.add('Mira');
    due()!.keepStill(CANVAS, RECT, true);
    expect([...r.$$<HTMLCanvasElement>('.hud-nearby__still')].map(({ width, height }) => [width, height])).toEqual([
      [80, 80],
      [80, 80],
    ]);
    r.come('Mira', { outfit: r.crowd.get('Mira')!.entity.outfit }, 0.4);
    r.follow();
    expect(due()).toBeUndefined();

    r.come('Mira', { outfit: outfit({ chest: 'tunic', head: 'cap' }) });
    drawn.delete('Mira');
    r.follow();
    expect(due()).toBeUndefined();
    drawn.add('Mira');
    expect(due()?.entityId).toBe('Mira');
  });

  it('is taken again once a dreamer stands whom it shows lying, and not as one it shows upright falls', () => {
    const r = rig();
    r.head.click();
    r.come('Mira');
    r.follow();
    let headUp = false;
    const due = () => r.frames.stillDue({ ...STANDING, holdsHeadUp: () => headUp });
    due()!.keepStill(CANVAS, RECT, headUp);
    expect(due()).toBeUndefined();
    headUp = true;
    expect(due()?.entityId).toBe('Mira');
    due()!.keepStill(CANVAS, RECT, headUp);
    expect(due()).toBeUndefined();
    headUp = false;
    expect(due()).toBeUndefined();
  });

  it('is copied from where the dreamer was drawn, counted from the top of the canvas', () => {
    const r = rig();
    r.head.click();
    r.come('Mira');
    r.follow();
    r.frames.stillDue(STANDING)!.keepStill(CANVAS, RECT, true);
    expect(copies).toEqual([[CANVAS, 40, 20, 80, 80, 0, 0, 80, 80]]);
  });

  it('is due until it was copied, and again once the browser gives its canvas back blank', () => {
    const r = rig();
    r.head.click();
    r.come('Mira');
    r.follow();
    const due = () => r.frames.stillDue(STANDING);
    canCopy = false;
    due()!.keepStill(CANVAS, RECT, true);
    expect(due()?.entityId).toBe('Mira');
    canCopy = true;
    due()!.keepStill(CANVAS, RECT, true);
    expect(due()).toBeUndefined();
    r.$$('.hud-nearby__still')[0]!.dispatchEvent(new Event('contextrestored'));
    expect(due()?.entityId).toBe('Mira');
  });

  it('is due at the largest size alone, and not while the list is folded', () => {
    const r = rig();
    r.head.click();
    for (const id of ['a', 'b', 'c', 'd', 'e']) r.come(id);
    r.follow();
    expect(r.frames.stillDue(STANDING)?.entityId).toBe('a');
    r.head.click();
    expect(r.frames.stillDue(STANDING)).toBeUndefined();
    r.head.click();
    r.come('f');
    r.follow();
    expect(r.frames.stillDue(STANDING)).toBeUndefined();
  });
});

describe('the dreamers near the player in the game', () => {
  let container: HTMLElement;

  beforeEach(() => {
    container = element('div');
    document.body.append(container);
  });

  afterEach(() => vi.restoreAllMocks());

  /** The player in a meadow, with Mira 5 m off and Joris 40 m off. */
  function playing() {
    let clock = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => clock);
    const { factory, latest } = fakeSocketFactory();
    const shell = ownShell(new AppShell({ container, capabilities: { hasWebGL: true }, startRendering: false, socketFactory: factory }));
    shell.controller.beginSession({ kind: 'login', credentials: { email: 'tester@example.com', password: 'hunter22', rememberMe: false } });
    const deliver = (message: SomnioMessage): void => latest().deliverText(encodeSomnioMessage(message));
    latest().open();
    deliver({ tag: 'hello', payload: { protocolVersion: SOMNIO_PROTOCOL_CONSTANTS.helloVersion } });
    deliver({ tag: 'loginResult', payload: { result: 'ok' } });
    deliver(enterSpaceFrame());
    deliver(sectorFrame(outdoorSector('Meadow', { x: 0, z: 0 })));
    deliver(entityFrame({ x: 5, z: 5 }));
    deliver(entityFrame({ id: 'mira', name: 'Mira', x: 5, z: 10, outfit: [] }));
    deliver(entityFrame({ id: 'joris', name: 'Joris', x: 5, z: 45, outfit: [] }));
    const frame = (): void => {
      clock += 16;
      (shell as unknown as { onFrame(timestamp: number): void }).onFrame(clock);
    };
    frame();
    const root = container.querySelector<HTMLElement>('.hud-nearby')!;
    root.querySelector<HTMLButtonElement>('.hud-nearby__head')!.click();
    frame();
    return { shell, deliver, frame, root, one: root.querySelector<HTMLButtonElement>('.hud-nearby__one')! };
  }

  it('shows the Health the server sends of one it lists, and a press on their frame makes them the target', () => {
    const { shell, deliver, frame, root, one } = playing();
    expect(root.querySelectorAll('.hud-nearby__one').length).toBe(1);
    deliver({ tag: 'nearbyVitals', payload: { dreamers: [{ entityId: 'mira', health: 0.57 }] } });
    frame();
    expect([one.querySelector('.hud-nearby__name')!.textContent, one.querySelector('.hud-bar')!.getAttribute('aria-label')]).toEqual(['Mira', 'Health 57%']);
    one.click();
    frame();
    expect([shell.session.target, one.getAttribute('aria-pressed')]).toEqual(['mira', 'true']);
  });

  it('hands the scene the share their frame shows of each in view, for the bar at their feet', () => {
    const { shell, deliver } = playing();
    const shown = vi.spyOn(shell.scene!, 'showNearbyHealth');
    const dreamers = [
      { entityId: 'gone', health: 0.4 },
      { entityId: 'joris', health: 0 },
      { entityId: 'mira', health: 0.57 },
    ];
    deliver({ tag: 'nearbyVitals', payload: { dreamers } });
    expect(shown.mock.lastCall).toEqual([
      new Map([
        ['joris', 0.01],
        ['mira', 0.57],
      ]),
    ]);
  });

  it('empties the Health of one who falls at once, in their frame and at their feet, before the server sends their next share', () => {
    const { shell, deliver, frame, one } = playing();
    deliver({ tag: 'nearbyVitals', payload: { dreamers: [{ entityId: 'mira', health: 0.57 }] } });
    const shown = vi.spyOn(shell.scene!, 'showNearbyHealth');
    deliver({ tag: 'condition', payload: { entityId: 'mira', condition: 'fallen' } });
    expect(shown.mock.lastCall).toEqual([new Map([['mira', 0]])]);
    frame();
    expect(one.querySelector('.hud-bar')!.getAttribute('aria-label')).toBe('Health 0%');
  });

  it("has the maps' cloud, the big map's legend, and their still drawn again once the world's canvas gets its context back, though no other canvas says anything", () => {
    const records = recordedContexts();
    const { shell, frame, root } = playing();
    const cloudCut = (): boolean => records.some((ops) => ops.some(({ args }) => args[0] === 'destination-out'));
    const legend = records.filter(({ canvas }) => canvas.closest('.hud-world-map__legend') !== null);
    const stillDue = () => shell.hud.nearby.stillDue({ isBodyDrawn: () => true, holdsHeadUp: () => true });
    stillDue()!.keepStill(root.querySelector('canvas')!, { x: 0, y: 0, width: 80, height: 80 }, true);
    for (let count = 0; count < 4; count += 1) frame();
    expect([cloudCut(), legend.length, stillDue()]).toEqual([true, 7, undefined]);

    for (const ops of records) ops.length = 0;
    container.querySelector('canvas')!.dispatchEvent(new Event('webglcontextrestored'));
    for (let count = 0; count < 4; count += 1) frame();
    expect([cloudCut(), legend.filter(({ length }) => length === 0), stillDue()?.entityId]).toEqual([true, [], 'mira']);
  });

  it('has them drawn at their own ring until their still is taken, which it is not off a canvas that lost its context', () => {
    const { shell, frame, one } = playing();
    recordCanvases();
    let lost = false;
    vi.spyOn(container.querySelector('canvas')!, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 1440, 900));
    vi.spyOn(one.querySelector('.hud-portrait')!, 'getBoundingClientRect').mockReturnValue(new DOMRect(20, 130, 40, 40));
    const copied = vi.fn();
    vi.spyOn(one.querySelector<HTMLCanvasElement>('.hud-nearby__still')!, 'getContext').mockReturnValue({ drawImage: copied } as never);
    (shell as unknown as { renderer: unknown }).renderer = Object.assign(recordingRenderer(), {
      info: { reset: () => {}, render: {} },
      domElement: container.querySelector('canvas')!,
      getPixelRatio: () => 1,
      getContext: () => ({ isContextLost: () => lost }),
    });
    const scene: WorldScene = shell.scene!;
    vi.spyOn(scene, 'drawCaptures').mockImplementation(() => {});
    const drawn = vi.spyOn(scene, 'isBodyDrawn').mockReturnValue(false);
    const subjects = vi.spyOn(scene, 'setPortraitSubject');
    const portraits = vi.spyOn(scene, 'drawPortraits').mockImplementation(() => {});
    const nearbyDrawn = () => portraits.mock.calls.map(([, views]) => views.some(({ slot }) => slot === 'nearby'));
    frame();
    drawn.mockReturnValue(true);
    lost = true;
    frame();
    expect(copied).not.toHaveBeenCalled();
    lost = false;
    frame();
    expect(copied).toHaveBeenCalledOnce();
    expect(subjects.mock.calls.filter(([slot]) => slot === 'nearby').map(([, id]) => id)).toEqual([undefined, 'mira', 'mira']);
    frame();
    expect(nearbyDrawn()).toEqual([false, true, true, false]);
    expect(copied).toHaveBeenCalledOnce();
    expect(subjects).toHaveBeenLastCalledWith('nearby', undefined);
  });
});
