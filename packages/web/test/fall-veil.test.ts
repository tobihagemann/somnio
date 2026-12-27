import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SOMNIO_PROTOCOL_CONSTANTS, encodeSomnioMessage } from '@somnio/protocol';
import type { Condition, SomnioMessage } from '@somnio/protocol';
import { AppShell } from '@/ui';
import { element, isHidden } from '@/ui/dom';
import { interiorSector, outdoorSector } from '../../core/test/support/worldFixture.ts';
import { fakeSocketFactory } from './helpers/fakeSocket';
import { recordingRenderer } from './helpers/recordingRenderer';
import { ownShell } from './helpers/shells';
import { enterSpaceFrame, entityFrame, sectorFrame } from './helpers/worldFixture';

describe('a fall in the game', () => {
  let container: HTMLElement;

  beforeEach(() => {
    container = element('div');
    document.body.append(container);
    vi.stubGlobal('CSS', { ...window.CSS, supports: () => true });
  });

  afterEach(() => {
    container.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  /** A shell whose player is about to join, and what the fall shows over its world. */
  function joining() {
    let clock = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => clock);
    const { factory, latest } = fakeSocketFactory();
    const shell = ownShell(new AppShell({ container, capabilities: { hasWebGL: true }, startRendering: false, socketFactory: factory }));
    shell.controller.beginSession({ kind: 'login', credentials: { email: 'tester@example.com', password: 'hunter22', rememberMe: false } });
    const deliver = (message: SomnioMessage): void => latest().deliverText(encodeSomnioMessage(message));
    latest().open();
    deliver({ tag: 'hello', payload: { protocolVersion: SOMNIO_PROTOCOL_CONSTANTS.helloVersion } });
    deliver({ tag: 'loginResult', payload: { result: 'ok' } });
    const enter = (condition: Condition, spaceId = 'outdoors'): void => {
      deliver(enterSpaceFrame(spaceId));
      deliver(sectorFrame(spaceId === 'outdoors' ? outdoorSector('Meadow', { x: 0, z: 0 }) : interiorSector(spaceId)));
      deliver(entityFrame({ x: 5, z: 5, condition }));
    };
    const turn = (condition: Condition): void => deliver({ tag: 'condition', payload: { entityId: 'self', condition } });
    const frame = (intervalMs = 16): void => {
      clock += intervalMs;
      (shell as unknown as { onFrame(timestamp: number): void }).onFrame(clock);
    };
    const [ground, lids] = [...container.querySelectorAll<HTMLElement>('.fall-veil')] as [HTMLElement, HTMLElement];
    const shown = (): string[] => [...(isHidden(ground) ? [] : ['ground']), ...(isHidden(lids) ? [] : ['lids'])];
    return { shell, deliver, enter, turn, frame, ground, lids, shown };
  }

  it('closes the lids once as a standing player falls, and leaves the gray', () => {
    const f = joining();
    f.enter('wounded');
    f.frame();
    expect(f.shown()).toEqual([]);

    f.turn('fallen');
    expect([f.shown(), f.ground.classList.contains('fall-veil--blink')]).toEqual([['ground', 'lids'], true]);
    f.frame(2200);
    expect(f.shown()).toEqual(['ground', 'lids']);
    f.frame(100);
    expect([f.shown(), f.ground.classList.contains('fall-veil--blink')]).toEqual([['ground'], false]);
    f.shell.render();
    f.frame();
    expect(f.shown()).toEqual(['ground']);
  });

  it('shows a player who joins fallen the gray at once', () => {
    const f = joining();
    f.enter('fallen');
    expect([f.shown(), f.ground.classList.contains('fall-veil--blink')]).toEqual([['ground'], false]);
  });

  it('keeps the gray through a door passed fallen, and closes no lids behind it', () => {
    const f = joining();
    f.enter('hale');
    f.turn('fallen');
    f.frame(2300);

    f.deliver(enterSpaceFrame('Hall'));
    f.shell.render();
    f.frame();
    expect(f.shown()).toEqual(['ground']);
    f.enter('fallen', 'Hall');
    expect(f.shown()).toEqual(['ground']);
  });

  it('closes no lids over a fall that happened on the way through a door', () => {
    const f = joining();
    f.enter('hale');
    f.enter('fallen', 'Hall');
    expect(f.shown()).toEqual(['ground']);
  });

  it('takes the gray away as the player wakes at the inn, and closes the lids over a fall there', () => {
    const f = joining();
    f.enter('fallen');
    f.enter('wounded', 'Inn');
    expect(f.shown()).toEqual([]);
    f.turn('fallen');
    expect(f.shown()).toEqual(['ground', 'lids']);
  });

  it('fades the gray out over 0.6 s as the player is raised, and starts whole at the next fall', () => {
    const f = joining();
    f.enter('fallen');
    f.turn('failing');
    f.frame(500);
    expect([f.shown(), f.ground.classList.contains('fall-veil--lifting')]).toEqual([['ground'], true]);
    f.frame(100);
    expect(f.shown()).toEqual([]);

    f.turn('fallen');
    expect(f.ground.classList.contains('fall-veil--lifting')).toBe(false);
    f.frame(700);
    expect(f.shown()).toEqual(['ground', 'lids']);
  });

  it.each([
    ['at noon outdoors', 12, 'outdoors', '0.00'],
    ['at night outdoors', 23, 'outdoors', '1.00'],
    ['at night in a room, whose light stays', 23, 'Inn', '0.00'],
  ])('tells the gray how far night has fallen %s', (_where, hour, space, night) => {
    const f = joining();
    f.enter('fallen', space);
    f.shell.controller.worldClock = { worldSeconds: hour * 3600, atMs: Date.now() };
    f.frame();
    expect(f.ground.style.getPropertyValue('--fall-night')).toBe(night);
  });

  it('is gone at once as the session ends', () => {
    const f = joining();
    f.enter('hale');
    f.turn('fallen');
    f.shell.controller.logOut();
    expect(f.shown()).toEqual([]);
  });

  it('turns gray without lids or mist under reduced motion', () => {
    const native = window.matchMedia.bind(window);
    vi.spyOn(window, 'matchMedia').mockImplementation((query) => {
      const list = native(query);
      if (query.includes('reduced-motion')) Object.defineProperty(list, 'matches', { value: true });
      return list;
    });
    const f = joining();
    f.enter('hale');
    f.turn('fallen');
    expect([f.shown(), f.ground.classList.contains('fall-veil--blink'), f.ground.querySelector('.fall-veil__mist')]).toEqual([['ground'], false, null]);
  });

  it('keeps the edges alone once the device gives up detail while the player lies there, and turns gray again as it takes it back', () => {
    const f = joining();
    const renderer = Object.assign(recordingRenderer(), {
      info: { reset: () => {}, render: { calls: 0, triangles: 0 }, programs: [] },
      getPixelRatio: () => 1,
      setPixelRatio: () => {},
      setSize: () => {},
    });
    (f.shell as unknown as { renderer: unknown }).renderer = renderer;
    f.enter('fallen');
    const slowFor = (seconds: number): (number | boolean)[] => {
      for (let drawn = 0; drawn < seconds * 5; drawn += 1) f.frame(200);
      return [f.shell.frameStats.summary()!.detailStep, f.ground.classList.contains('fall-veil--edges')];
    };
    expect(slowFor(5)).toEqual([0, false]);
    expect(slowFor(5)).toEqual([1, true]);
    expect(slowFor(16)).toEqual([0, false]);
  });

  it.each(['backdrop-filter', 'mask-composite'])('shows the edges alone in a browser without %s', (missing) => {
    vi.stubGlobal('CSS', { ...window.CSS, supports: (property: string) => property !== missing });
    const f = joining();
    f.enter('fallen');
    expect([f.shown(), f.ground.classList.contains('fall-veil--edges')]).toEqual([['ground'], true]);
  });

  it('leaves each portrait that shows open, and grows the middle with the zoom', () => {
    const f = joining();
    f.enter('fallen');
    const holes = (): string => f.ground.style.getPropertyValue('--portrait-holes');
    const canvas = container.querySelector('canvas')!;
    vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 1440, 900));
    f.frame();
    expect(holes()).toBe('none');
    expect(f.ground.style.getPropertyValue('--fall-meter')).toBe('64.29px');

    const { own, body } = f.shell.hud.portraits;
    vi.spyOn(own, 'getBoundingClientRect').mockReturnValue(new DOMRect(20, 30, 70, 70));
    // The Character window's page shows the top of the body's rect alone.
    vi.spyOn(body, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 200, 290, 240));
    vi.spyOn(f.shell.hud.bodyPage, 'getBoundingClientRect').mockReturnValue(new DOMRect(50, 180, 400, 120));
    canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: -2000, cancelable: true }));
    f.frame();
    expect(holes()).toBe(
      'radial-gradient(circle at 36px 36px, #000 36px, transparent 36px) 19px 29px / 72px 72px no-repeat, ' +
        'linear-gradient(#000 0 0) 99px 199px / 292px 101px no-repeat',
    );
    expect(f.lids.style.getPropertyValue('--portrait-holes')).toBe(holes());
    // A bubble or a marker laid out behind a panel does not show through its portrait either.
    for (const layer of ['#somnio-bubbles', '.hud-sensed']) {
      expect(container.querySelector<HTMLElement>(layer)!.style.getPropertyValue('--portrait-holes'), layer).toBe(holes());
    }
    expect(f.ground.style.getPropertyValue('--fall-meter')).toBe('90.00px');
  });

  it('leaves them open in the red screen edge too, while the player stands with their Health low', () => {
    const f = joining();
    f.enter('hurt');
    const edge = container.querySelector<HTMLElement>('.hud-low-health')!;
    const holes = (): string => edge.style.getPropertyValue('--portrait-holes');
    vi.spyOn(container.querySelector('canvas')!, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 1440, 900));
    vi.spyOn(f.shell.hud.portraits.own, 'getBoundingClientRect').mockReturnValue(new DOMRect(20, 30, 70, 70));
    const pools = { balanceCurrent: 100, balanceMax: 100, spiritCurrent: 100, spiritMax: 100 };
    f.deliver({ tag: 'energy', payload: { healthCurrent: 90, healthMax: 100, ...pools } });
    f.frame();
    expect([isHidden(edge), holes()]).toEqual([true, '']);
    f.deliver({ tag: 'energy', payload: { healthCurrent: 30, healthMax: 100, ...pools } });
    f.frame();
    expect([isHidden(edge), holes()]).toEqual([false, 'radial-gradient(circle at 36px 36px, #000 36px, transparent 36px) 19px 29px / 72px 72px no-repeat']);
  });
});
