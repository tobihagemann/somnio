import type * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PEOPLES } from '@somnio/core';
import { SOMNIO_PROTOCOL_CONSTANTS, decodeSomnioMessage, encodeSomnioMessage } from '@somnio/protocol';
import type { CharacterSummaryMessage, Condition, SomnioMessage } from '@somnio/protocol';
import { AppShell } from '@/ui';
import { element, isHidden } from '@/ui/dom';
import { ORTHO_RIG } from '@/scene/cameraRig';
import { interiorSector } from '../../core/test/support/worldFixture.ts';
import { fakeSocketFactory } from './helpers/fakeSocket';
import { ownShell } from './helpers/shells';
import { enterSpaceFrame, entityFrame, sectorFrame } from './helpers/worldFixture';

/**
 * The stage behind the dreamer screens as the shell drives it, beside the real reel and over the real
 * scene, frame by frame. The scene settles when a test says so.
 */

const place = { spaceId: 'outdoors', x: 10, z: 10 };
const saibot: CharacterSummaryMessage = {
  id: 'saibot',
  name: 'Saibot',
  people: 'vigils',
  role: 'fighter',
  level: 9,
  outfit: [{ slot: 'mainHand', baseId: 'sword', tier: 1 }],
  place,
};
const ida: CharacterSummaryMessage = { id: 'ida', name: 'Ida', people: 'umbrae', level: 1, outfit: [], place };
const odd: CharacterSummaryMessage = { id: 'odd', name: '健さん', people: 'somnambuli', level: 1, outfit: [], place };

describe('the dreamers in the Library', () => {
  let container: HTMLElement;

  beforeEach(() => {
    container = element('div');
    document.body.append(container);
  });

  afterEach(() => {
    container.remove();
    vi.restoreAllMocks();
  });

  const rect = (left: number, top: number, width: number, height: number): DOMRect => new DOMRect(left, top, width, height);

  /** A shell on the login card, with what draws the scene each frame recorded. */
  function onLogin({ reducedMotion = false } = {}) {
    if (reducedMotion) {
      const native = window.matchMedia.bind(window);
      vi.spyOn(window, 'matchMedia').mockImplementation((query) => {
        const list = native(query);
        if (query.includes('reduced-motion')) Object.defineProperty(list, 'matches', { value: true });
        return list;
      });
    }
    let clock = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => clock);
    const { factory, latest } = fakeSocketFactory();
    const shell = ownShell(new AppShell({ container, capabilities: { hasWebGL: true }, startRendering: false, socketFactory: factory }));
    const scene = shell.scene!;
    const settled = { is: true };
    vi.spyOn(scene, 'isSettled').mockImplementation(() => settled.is);
    // The reel's lands take seconds to build, and nothing here looks at them.
    const addSector = scene.addSector.bind(scene);
    vi.spyOn(scene, 'addSector').mockImplementation((view, outdoorDoorIds) => {
      if (view.kind === 'interior') addSector(view, outdoorDoorIds);
    });
    let drew: ('reel' | 'stage')[] = [];
    const [frameShot, frameStage] = [scene.frameShot.bind(scene), scene.frameStage.bind(scene)];
    vi.spyOn(scene, 'frameShot').mockImplementation((...args) => {
      drew.push('reel');
      frameShot(...args);
    });
    vi.spyOn(scene, 'frameStage').mockImplementation((stage) => {
      if (stage !== undefined) drew.push('stage');
      frameStage(stage);
    });
    /** Runs a frame and answers what drew the scene in it. */
    const frame = (intervalMs = 50): string => {
      drew = [];
      clock += intervalMs;
      (shell as unknown as { onFrame(timestamp: number): void }).onFrame(clock);
      return [...new Set(drew)].join('+');
    };
    const frames = (seconds: number): Set<string> => new Set(Array.from({ length: Math.round(seconds / 0.05) }, () => frame()));
    const deliver = (message: SomnioMessage): void => latest().deliverText(encodeSomnioMessage(message));
    const list = (...characters: CharacterSummaryMessage[]): void => deliver({ tag: 'characters', payload: { characters } });
    const logIn = (...characters: CharacterSummaryMessage[]): void => {
      shell.controller.beginSession({ kind: 'login', credentials: { email: 'tester@example.com', password: 'hunter22', rememberMe: false } });
      latest().open();
      deliver({ tag: 'hello', payload: { protocolVersion: SOMNIO_PROTOCOL_CONSTANTS.helloVersion } });
      deliver({ tag: 'loginResult', payload: { result: 'ok' } });
      list(...characters);
      latest().sent.length = 0;
    };
    const press = (label: string): void =>
      [...container.querySelectorAll<HTMLButtonElement>('.overlay-scrim:not(.hidden) button')].find((node) => node.textContent === label)!.click();
    const dip = (): number | 'hidden' => {
      const node = container.querySelector<HTMLElement>('.splash-dip')!;
      return isHidden(node) ? 'hidden' : Number(node.style.opacity || 0);
    };
    /** Who stands in the picture, by the stage's own ids: before the near plane and between its edges. */
    const inPicture = (): string[] =>
      [...(scene as unknown as { entityStates: Map<string, unknown> }).entityStates.keys()].filter((id) => {
        const at = scene._positionFor(id)!;
        const point = scene.camera.position.clone().set(at.x, at.y, at.z).project(scene.camera);
        return Math.abs(point.x) <= 1 && point.z >= -1 && point.z <= 1;
      });
    const sent = (): SomnioMessage[] => latest().sent.map((text) => decodeSomnioMessage(text));
    return { shell, scene, settled, frame, frames, deliver, list, logIn, latest, press, dip, inPicture, sent };
  }

  it('takes turns with the reel, by the screen over them, and never draws in one frame with it', () => {
    const f = onLogin();
    expect(f.frames(0.15)).toEqual(new Set(['reel']));
    f.logIn(saibot, ida);
    expect(f.frames(0.15)).toEqual(new Set(['stage']));
    f.press('New Dreamer');
    expect(f.frames(0.15)).toEqual(new Set(['stage']));
    f.press('Back');
    f.press('Delete Saibot');
    expect(f.frames(0.15)).toEqual(new Set(['stage']));
    f.press('Cancel');
    expect(f.frames(0.15)).toEqual(new Set(['stage']));
    expect(f.shell.splash!.currentShotId).toBeUndefined();

    f.press('Log Out');
    expect(f.frames(0.15)).toEqual(new Set(['reel']));
    expect(f.shell.splash!.currentShotId).toBe('town');

    f.logIn(ida);
    expect(f.frames(0.15)).toEqual(new Set(['stage']));
    f.latest().deliverClose();
    expect(f.frames(0.15)).toEqual(new Set(['reel']));
  });

  it('is dark until the scene has settled, for at most 3 s, then clears', () => {
    const f = onLogin();
    f.settled.is = false;
    f.logIn(saibot);
    for (let drawn = 0; drawn < 55; drawn += 1) {
      f.frame();
      expect(f.dip()).toBe(1);
    }
    f.frames(0.5);
    expect(f.dip()).toBeLessThan(1);
    f.frames(0.5);
    expect(f.dip()).toBe(0);

    // The one just made is dressed in the dark too.
    f.press('New Dreamer');
    f.list(saibot, ida);
    f.frame();
    expect(f.dip()).toBe(1);
    f.settled.is = true;
    f.frames(0.5);
    expect(f.dip()).toBe(0);
  });

  it('stays dark for as long as the models it waits for are coming, and counts its 3 s from there', () => {
    const f = onLogin();
    f.settled.is = false;
    const awaits = vi.spyOn(f.scene, 'awaitsModels').mockReturnValue(true);
    f.logIn(saibot);
    f.frames(5);
    expect(f.dip()).toBe(1);
    awaits.mockReturnValue(false);
    f.frames(2.5);
    expect(f.dip()).toBe(1);
    f.frames(1.5);
    expect(f.dip()).toBe(0);
  });

  it('says over Play that the world is loading while the models round the dreamer played are, and offers to load them again after 3 s', () => {
    const f = onLogin();
    f.logIn(saibot, ida);
    const here = vi.spyOn(f.scene, 'joinPrepared').mockReturnValue(false);
    const retried = vi.spyOn(f.scene, 'retryEntry').mockImplementation(() => {});
    const note = container.querySelector<HTMLElement>('.dreamer-screen__middle .loading-note')!;
    const again = note.querySelector('button')!;
    f.frame();
    expect(isHidden(note)).toBe(true);
    f.press('Play');
    f.frame();
    expect([isHidden(note), note.querySelector('p')!.textContent, isHidden(again), f.sent()]).toEqual([false, 'Loading the world...', true, []]);
    f.frames(3);
    expect(isHidden(again)).toBe(false);
    again.click();
    expect(retried).toHaveBeenCalledOnce();
    here.mockReturnValue(true);
    f.frame();
    f.frame();
    expect([isHidden(note), f.sent()]).toEqual([true, [{ tag: 'selectCharacter', payload: { characterId: 'saibot' } }]]);
  });

  it('waits anew for each visit, not on from one cut short', () => {
    const f = onLogin();
    f.settled.is = false;
    f.logIn(saibot);
    f.frames(2.5);
    f.press('Log Out');
    f.frames(0.15);
    f.logIn(saibot);
    f.frames(2.5);
    expect(f.dip()).toBe(1);
  });

  it('dresses a dreamer again whose gear a later list tells otherwise, and leaves the others standing', () => {
    const f = onLogin();
    f.logIn({ ...saibot, outfit: [] }, ida);
    f.frames(0.5);
    const placed = vi.spyOn(f.scene, 'placeEntity');
    f.list(saibot, ida);
    f.frames(0.5);
    expect(placed.mock.calls.map(([{ id, outfit }]) => [id, outfit])).toEqual([['stage:dreamer:saibot', saibot.outfit]]);
    expect(f.inPicture()).toEqual(['stage:dreamer:saibot']);
  });

  it('cuts from the dark under reduced motion', () => {
    const f = onLogin({ reducedMotion: true });
    f.settled.is = false;
    f.logIn(saibot);
    f.frame();
    expect(f.dip()).toBe(1);
    f.settled.is = true;
    f.frame();
    expect(f.dip()).toBe(0);
  });

  it('stands the chosen dreamer alone in the picture, changing places with nothing placed again', () => {
    const f = onLogin();
    f.logIn(saibot, ida, odd);
    f.frames(0.5);
    expect(f.inPicture()).toEqual(['stage:dreamer:saibot']);
    const place = vi.spyOn(f.scene, 'placeEntity');
    const rows = [...container.querySelectorAll<HTMLButtonElement>('.dreamer-row')];
    for (const [index, id] of [
      [1, 'ida'],
      [2, 'odd'],
      [0, 'saibot'],
    ] as const) {
      rows[index]!.click();
      f.frame();
      expect(f.inPicture()).toEqual([`stage:dreamer:${id}`]);
      expect(f.dip()).toBe(0);
    }
    f.press('New Dreamer');
    f.frame();
    for (const [index, input] of [...container.querySelectorAll<HTMLInputElement>('.people-choice > input')].entries()) {
      input.click();
      f.frame();
      expect(f.inPicture()).toEqual([`stage:people:${PEOPLES[index]!}`]);
      expect(f.dip()).toBe(0);
    }
    f.press('Back');
    f.frame();
    expect(f.inPicture()).toEqual(['stage:dreamer:saibot']);
    expect(place).not.toHaveBeenCalled();
  });

  it.each([false, true])(
    'turns the chosen dreamer while a drag holds them, and lets them face the player again after (reduced motion: %s)',
    (reducedMotion) => {
      const f = onLogin({ reducedMotion });
      f.logIn(saibot, ida);
      f.frame();
      const room = container.querySelector<HTMLElement>('.dreamer-screen--dreamers .dreamer-screen__room')!;
      const captured: number[] = [];
      room.setPointerCapture = (pointerId) => captured.push(pointerId);
      const pointer = (type: string, clientX: number, init: PointerEventInit = {}): boolean =>
        room.dispatchEvent(new PointerEvent(type, { pointerId: 1, pointerType: 'mouse', button: 0, clientX, ...init }));
      const facing = (id: string): number => Math.round((f.scene._yawFor(`stage:dreamer:${id}`)! * 180) / Math.PI);
      const held = (): boolean => document.documentElement.classList.contains('hud-grabbing');
      expect(facing('saibot')).toBe(30);

      pointer('pointerdown', 400, { button: 2 });
      pointer('pointermove', 500);
      f.frame();
      expect(facing('saibot')).toBe(30);

      pointer('pointerdown', 400);
      expect([captured, held()]).toEqual([[1], true]);
      pointer('pointermove', 460);
      f.frames(2);
      expect(facing('saibot')).toBe(71);
      expect(f.inPicture()).toEqual(['stage:dreamer:saibot']);

      pointer('lostpointercapture', 460);
      expect(held()).toBe(false);
      pointer('pointermove', 600);
      f.frame(250);
      // Half way back.
      expect(facing('saibot')).toBe(reducedMotion ? 30 : 51);
      f.frame(250);
      expect(facing('saibot')).toBe(30);
    },
  );

  it('turns a dreamer dragged most of the way round back by the shorter way, and takes hold of one still turning where they are', () => {
    const f = onLogin();
    f.logIn(saibot, ida);
    const room = container.querySelector<HTMLElement>('.dreamer-screen--dreamers .dreamer-screen__room')!;
    room.setPointerCapture = () => {};
    const pointer = (type: string, clientX: number): boolean => room.dispatchEvent(new PointerEvent(type, { pointerId: 1, button: 0, clientX }));
    const facing = (id: string): number => Math.round(((((f.scene._yawFor(`stage:dreamer:${id}`)! * 180) / Math.PI) % 360) + 360) % 360);
    f.frame();

    // 412.5 degrees round, 52.5 past a whole turn.
    pointer('pointerdown', 0);
    pointer('pointermove', 600);
    f.frame();
    expect(facing('saibot')).toBe(83);
    pointer('lostpointercapture', 600);
    f.frame(250);
    expect(facing('saibot')).toBe(56);

    pointer('pointerdown', 0);
    f.frame(1000);
    expect(facing('saibot')).toBe(56);
    pointer('pointermove', 60);
    f.frame();
    expect(facing('saibot')).toBe(98);
    container.querySelectorAll<HTMLButtonElement>('.dreamer-row')[1]!.click();
    f.frame();
    expect(facing('ida')).toBe(30);
  });

  it("lights the stage with the pool's last three lights, and the Library's flames with the rest", () => {
    const f = onLogin();
    f.logIn(saibot);
    f.frame();
    const pool = (f.scene as unknown as { propLights: THREE.PointLight[] }).propLights;
    const lit = (): number[] => pool.slice(-3).map(({ intensity }) => intensity);
    expect(lit()).toEqual([8, 2.2, 4]);
    expect(pool.slice(0, -3).some(({ intensity }) => intensity > 0)).toBe(true);
  });

  it('takes a deleted dreamer out of the room and stands the next one there', () => {
    const f = onLogin();
    f.logIn(saibot, ida);
    f.frame();
    f.press('Delete Saibot');
    f.press('Delete');
    f.list(ida);
    f.deliver({ tag: 'characterResult', payload: { result: 'ok' } });
    f.frame();
    expect(f.inPicture()).toEqual(['stage:dreamer:ida']);
    expect(f.scene._positionFor('stage:dreamer:saibot')).toBeUndefined();
  });

  it.each([
    [1440, 900, 1082, 806],
    [900, 675, 542, 590],
    [852, 393, 558, 322],
  ])('keeps whoever the picture is of inside the room its panel leaves at %i×%i, through a resize', (width, height, free, foot) => {
    const f = onLogin();
    const size = { width: 1920, height: 1080 };
    vi.spyOn(container, 'clientWidth', 'get').mockImplementation(() => size.width);
    vi.spyOn(container, 'clientHeight', 'get').mockImplementation(() => size.height);
    let room = rect(0, 0, 1560, 990);
    for (const screen of [f.shell.overlays.dreamers, f.shell.overlays.newDreamer]) {
      vi.spyOn(screen.room, 'getBoundingClientRect').mockImplementation(() => room);
    }
    f.logIn(saibot);
    f.press('New Dreamer');
    f.frames(0.1);
    Object.assign(size, { width, height });
    room = rect(0, 0, free, foot);
    f.scene.setViewportSize(width, height);
    f.frame();

    const pixelsPerMeter = height / (f.scene.camera.top - f.scene.camera.bottom);
    // A body is up to 0.8 m across its hands.
    expect(free).toBeGreaterThanOrEqual(0.8 * pixelsPerMeter);
    const middleOf = (id: string): number => ((f.scene._viewportPointFor(id)!.x + 1) / 2) * width;
    expect(middleOf('stage:people:vigils')).toBeCloseTo(free / 2, 0);
    f.press('Back');
    f.frame();
    expect(middleOf('stage:dreamer:saibot')).toBeCloseTo(free / 2, 0);
  });

  const conditions: Condition[] = ['hale', 'fallen'];
  it.each([true, false].flatMap((waited) => conditions.map((condition) => [waited, condition] as const)))(
    'gives way to the world in the dark, with Play pressed after it settled (%s) and the player entering %s',
    (waited, condition) => {
      const f = onLogin();
      f.settled.is = waited;
      f.logIn(saibot);
      f.frames(waited ? 1 : 0.1);
      expect(f.dip()).toBe(waited ? 0 : 1);
      expect(f.scene.camera.near).toBeGreaterThan(ORTHO_RIG.nearClip);
      f.press('Play');
      expect(f.sent()).toEqual([{ tag: 'selectCharacter', payload: { characterId: 'saibot' } }]);
      f.frame();

      f.deliver(enterSpaceFrame('EdariaInn'));
      f.deliver(sectorFrame(interiorSector('EdariaInn')));
      for (let drawn = 0; drawn < 80; drawn += 1) {
        expect(f.frame()).toBe('');
        expect(f.dip()).toBe(1);
      }
      expect(f.scene.camera.near).toBe(ORTHO_RIG.nearClip);

      f.deliver(entityFrame({ x: 5, z: 5, condition }));
      expect(f.dip()).toBe('hidden');
      expect(f.frame()).toBe('');
      expect(f.scene._cameraScale()).toBe(ORTHO_RIG.defaultScale);

      f.shell.controller.logOut();
      expect(f.frames(0.15)).toEqual(new Set(['reel']));
    },
  );

  it('comes back in the dark as the player leaves the game, saying nothing of having no dreamers, and stands the one just played there', () => {
    const f = onLogin();
    f.logIn(ida, saibot);
    f.frames(0.5);
    f.press('Play');
    f.deliver(enterSpaceFrame('EdariaInn'));
    f.deliver(sectorFrame(interiorSector('EdariaInn')));
    f.deliver(entityFrame({ x: 5, z: 5 }));
    f.frame();

    f.settled.is = false;
    const typed = container.querySelector<HTMLTextAreaElement>('.hud-chat__field')!;
    typed.value = 'Wait for me';
    dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    f.press('Leave Game');
    expect(f.sent().at(-1)).toEqual({ tag: 'leaveGame', payload: {} });
    expect(f.frames(0.15)).toEqual(new Set(['stage']));
    expect(f.dip()).toBe(1);
    const screen = container.querySelector<HTMLElement>('.dreamer-screen--dreamers')!;
    expect(isHidden(screen.querySelector('.dreamer-panel > .service-text')!)).toBe(true);
    expect([...screen.querySelectorAll('button')].filter((node) => !isHidden(node) && !node.disabled).map((node) => node.textContent)).toEqual(['Log Out']);

    f.list(saibot, ida);
    expect(typed.value).toBe('');
    f.settled.is = true;
    f.frames(0.5);
    expect(f.dip()).toBe(0);
    expect(f.inPicture()).toEqual(['stage:dreamer:saibot']);
    expect(f.sent().at(-1)).toEqual({ tag: 'leaveGame', payload: {} });
  });

  it("counts a raise down on the fallen notice's bar with the frames alone", () => {
    const f = onLogin();
    f.logIn(saibot);
    f.press('Play');
    f.deliver(enterSpaceFrame('EdariaInn'));
    f.deliver(sectorFrame(interiorSector('EdariaInn')));
    f.deliver(entityFrame({ x: 5, z: 5, condition: 'fallen' }));
    f.deliver({ tag: 'raising', payload: { targetId: 'self', healerIds: ['lumi'], state: 'holding', progress: 0, seconds: 6 } });
    const left = () => container.querySelector('.fallen-notice [role="progressbar"]')!.getAttribute('aria-valuetext');
    f.frame();
    const first = left();
    f.frame(2000);
    expect([first, left()]).toEqual(['6 s', '4 s']);
  });

  it('leaves a join from the login card without a dark of its own', () => {
    const f = onLogin();
    f.frames(1);
    f.logIn(saibot);
    f.deliver(enterSpaceFrame('EdariaInn'));
    f.frame();
    expect(f.dip()).toBe(0);
  });

  it('leaves the screens working over the empty splash after a throw, and is not tried again until the next login', () => {
    const f = onLogin();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const failing = vi.spyOn(f.scene, 'frameStage').mockImplementation(() => {
      throw new Error('lost');
    });
    f.logIn(saibot, ida);
    expect(f.frames(4)).toEqual(new Set(['']));
    expect(failing).toHaveBeenCalledOnce();
    expect(f.dip()).toBe(0);

    f.press('New Dreamer');
    f.frame();
    const third = container.querySelectorAll<HTMLInputElement>('.people-choice > input')[2]!;
    third.click();
    container.querySelector<HTMLInputElement>('.dreamer-form input')!.value = 'Odo';
    container.querySelector<HTMLFormElement>('.dreamer-form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    expect(f.sent()).toEqual([{ tag: 'createCharacter', payload: { name: 'Odo', people: 'umbrae' } }]);
    f.list(saibot, { ...ida, id: 'odo', name: 'Odo' }, ida);
    f.deliver({ tag: 'characterResult', payload: { result: 'ok' } });
    f.press('Play');
    expect(f.sent().at(-1)).toEqual({ tag: 'selectCharacter', payload: { characterId: 'odo' } });
    f.deliver({ tag: 'characterResult', payload: { result: 'failure' } });

    f.press('Log Out');
    expect(f.frames(0.15)).toEqual(new Set(['reel']));
    failing.mockRestore();
    f.logIn(saibot);
    f.frame();
    expect(f.inPicture()).toEqual(['stage:dreamer:saibot']);
  });

  it('draws each row the portrait of its dreamer and each people theirs, cut to what the list shows, and hands the portraits back to the HUD', () => {
    const f = onLogin();
    vi.spyOn(container.querySelector('#somnio-canvas')!, 'getBoundingClientRect').mockReturnValue(rect(0, 0, 1000, 600));
    f.logIn(saibot, ida);
    const list = container.querySelector('.dreamer-list')!;
    vi.spyOn(list, 'getBoundingClientRect').mockReturnValue(rect(700, 100, 280, 60));
    for (const [index, node] of [...list.querySelectorAll('.hud-portrait')].entries()) {
      vi.spyOn(node, 'getBoundingClientRect').mockReturnValue(rect(710, 110 + 70 * index, 40, 40));
    }
    f.frame();
    const holes = container.querySelector<HTMLElement>('.splash-veil')!.style.getPropertyValue('--portrait-holes');
    // The second portrait lies wholly past the list's foot.
    expect(holes.match(/radial-gradient/g)).toHaveLength(1);
    const subjects = (): Record<string, string | undefined> => ({
      ...(f.scene as unknown as { portraitSubjects: Record<string, string | undefined> }).portraitSubjects,
    });
    const drawPortraits = vi.spyOn(f.scene, 'drawPortraits').mockImplementation(() => {});
    vi.spyOn(f.scene, 'drawCaptures').mockImplementation(() => {});
    (f.shell as unknown as { renderer: unknown }).renderer = {
      info: { reset: () => {}, render: { calls: 0, triangles: 0 }, programs: [] },
      domElement: { width: 1000, height: 600 },
      getPixelRatio: () => 1,
      render: () => {},
    };
    f.frame();
    expect(drawPortraits.mock.lastCall![1].map(({ slot, scissor }) => [slot, scissor.height])).toEqual([['own', 40]]);
    expect([subjects()['own'], subjects()['target']]).toEqual(['stage:dreamer:saibot', 'stage:dreamer:ida']);
    f.press('New Dreamer');
    f.frame();
    expect(['own', 'target', 'targetOfTarget', 'carrier'].map((slot) => subjects()[slot])).toEqual(PEOPLES.map((people) => `stage:people:${people}`));
    f.press('Back');

    f.deliver(enterSpaceFrame('EdariaInn'));
    f.deliver(sectorFrame(interiorSector('EdariaInn')));
    f.deliver(entityFrame({ x: 5, z: 5 }));
    f.frame();
    expect([subjects()['own'], subjects()['target']]).toEqual(['self', undefined]);
  });
});
