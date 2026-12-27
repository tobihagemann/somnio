import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppShell } from '@/ui/appShell';
import { element } from '@/ui/dom';

/**
 * The game's fonts and the gate the shell waits behind, driven through the entry module. A font that
 * failed or came late must leave the page and the drawn text in the browser's own fonts for good, and
 * `happy-dom` has no `FontFace`, so one here stands in and is settled by hand.
 */

interface StandInFace {
  family: string;
  weight: string;
  load: () => Promise<unknown>;
  settle: (failure?: Error) => void;
}

describe("the game's fonts", () => {
  let faces: StandInFace[];
  let added: StandInFace[];
  /** What the console was warned of. */
  let warnings: unknown[];
  /** The family each shell made found its text in. */
  let made: string[];
  let installed: AppShell | undefined;

  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    faces = [];
    added = [];
    made = [];
    installed = undefined;
    // Mocked anew for each test, so the shell reads the module instance that test loaded.
    vi.doMock('@/ui/appShell', async () => {
      const { gameFont } = await import('@/ui/fonts');
      return {
        AppShell: class {
          constructor() {
            made.push(gameFont('text').family);
          }
        },
      };
    });
    vi.doMock('@/debugApi', () => ({ installDebugAPI: (shell: AppShell) => (installed = shell) }));
    vi.stubGlobal(
      'FontFace',
      class implements StandInFace {
        readonly family: string;
        readonly weight: string;
        settle!: (failure?: Error) => void;
        private readonly loaded: Promise<unknown>;

        constructor(family: string, _source: string, descriptors: { weight: string }) {
          this.family = family;
          this.weight = descriptors.weight;
          this.loaded = new Promise((resolve, reject) => {
            this.settle = (failure) => (failure === undefined ? resolve(this) : reject(failure));
          });
          faces.push(this);
        }

        load(): Promise<unknown> {
          return this.loaded;
        }
      },
    );
    Object.defineProperty(document, 'fonts', { value: { add: (face: StandInFace) => added.push(face) }, configurable: true });
    document.body.replaceChildren(element('div', { attributes: { id: 'somnio-root' } }));
    document.documentElement.removeAttribute('style');
    warnings = [];
    vi.spyOn(console, 'warn').mockImplementation((warning) => void warnings.push(warning));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    Reflect.deleteProperty(document, 'fonts');
    document.documentElement.removeAttribute('style');
  });

  /** Starts the client, up to its wait for the fonts. */
  async function start(): Promise<void> {
    void import('@/main');
    // The import settles in the event loop's own time, while the limit's clock stands still.
    while (faces.length === 0) await new Promise((resolve) => setImmediate(resolve));
  }

  /** The families the page's text is told to take, `''` while the stylesheet's own stand. */
  const pageFonts = (): string[] => ['--somnio-title-font', '--somnio-text-font'].map((name) => document.documentElement.style.getPropertyValue(name));

  it('makes the shell once every file is in, the page and the drawn text both in the loaded fonts', async () => {
    await start();
    for (const face of faces.slice(1)) face.settle();
    await vi.advanceTimersByTimeAsync(2999);
    expect([made, added, pageFonts()]).toEqual([[], [], ['', '']]);

    faces[0]!.settle();
    await vi.advanceTimersByTimeAsync(0);
    expect(made).toEqual([expect.stringMatching(/^'Alegreya Sans', system-ui/)]);
    expect(added.map(({ family, weight }) => `${family} ${weight}`)).toEqual([
      'Grenze 500',
      'Grenze 600',
      'Grenze 700',
      'Alegreya Sans 400',
      'Alegreya Sans 500',
      'Alegreya Sans 700',
    ]);
    expect(pageFonts()).toEqual([expect.stringMatching(/^'Grenze', system-ui/), made[0]]);
    await vi.advanceTimersByTimeAsync(10_000);
    expect([made.length, warnings.length]).toEqual([1, 0]);
  });

  /** The shell made once in the browser's fonts, and still in them after every file has come in. */
  async function expectLeftOut(): Promise<void> {
    for (const face of faces) face.settle();
    await vi.advanceTimersByTimeAsync(10_000);
    const { gameFont } = await import('@/ui/fonts');
    expect([made, gameFont('text').family]).toEqual([[expect.stringMatching(/^system-ui/)], made[0]]);
    expect([added, pageFonts(), warnings.length]).toEqual([[], ['', ''], 1]);
  }

  it('leaves both fonts out as soon as one file fails, the others that came in included', async () => {
    await start();
    faces[4]!.settle(new Error('404'));
    await vi.advanceTimersByTimeAsync(0);
    expect(made.length).toBe(1);
    await expectLeftOut();
  });

  it('leaves both fonts out at the limit, a file that comes in later changing nothing', async () => {
    await start();
    for (const face of faces.slice(0, 5)) face.settle();
    await vi.advanceTimersByTimeAsync(2999);
    expect(made).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(made.length).toBe(1);
    await expectLeftOut();
  });

  describe('a line said', () => {
    /** Each letter is 10 wide in the browser's font, 5 in the loaded one, and twice that in its bold. */
    function letterWidth(font: string): number {
      if (!font.includes('Alegreya Sans')) return 10;
      return font.startsWith('700') ? 10 : 5;
    }

    beforeEach(() => {
      vi.doUnmock('@/ui/appShell');
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((kind: string) =>
        kind === '2d'
          ? new Proxy(
              {
                font: '',
                measureText(text: string) {
                  return { width: text.length * letterWidth(this.font) };
                },
              },
              // The shell draws as it is made, which changes nothing here.
              { get: (own, name) => (name in own ? own[name as keyof typeof own] : () => undefined) },
            )
          : null) as never);
    });

    afterEach(() => installed?.dispose());

    /** The lines a dreamer's words are laid out in, by the shell made once the fonts are settled. */
    async function linesOf(kind: 'say' | 'yell'): Promise<readonly string[]> {
      await vi.waitFor(() => expect(installed).toBeDefined());
      const { controller } = installed!;
      const shown = vi.spyOn(controller.renderSurface, 'showSpeechBubble');
      controller.dispatch({ tag: 'serverSay', payload: { entityId: 'mira', name: 'Mira', x: 0, z: 0, text: 'aaaaaaaaaa bbbbbbbbbb', kind, clarity: 1 } });
      return shown.mock.lastCall![0].lines;
    }

    it('wraps to the loaded font after a good load, a yell to its bold', async () => {
      await start();
      for (const face of faces) face.settle();
      expect(await linesOf('say')).toEqual(['aaaaaaaaaa bbbbbbbbbb']);
      expect(await linesOf('yell')).toEqual(['aaaaaaaaaa', 'bbbbbbbbbb']);
    });

    it("wraps to the browser's font after a failure", async () => {
      await start();
      faces[0]!.settle(new Error('404'));
      expect(await linesOf('say')).toEqual(['aaaaaaaaaa', 'bbbbbbbbbb']);
    });
  });
});
