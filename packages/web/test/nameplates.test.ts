import { CONDITIONS, PROTOCOL_BYTE_CAPS, utf8ByteLength } from '@somnio/protocol';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HEALTH_COLORS, LEVEL_COLORS, barFill, nameColor, plaquesOf, renderHealthBar, renderName } from '@/scene/nameplates';
import { recordCanvases } from './helpers/recordedCanvases';

afterEach(() => vi.restoreAllMocks());

const YES_NO = [false, true] as const;

/** Every state a body's plaques are picked from. */
const BODIES = (['player', 'peer', 'npc', 'monster', 'summon'] as const).flatMap((kind) =>
  CONDITIONS.flatMap((condition) =>
    YES_NO.flatMap((own) =>
      YES_NO.flatMap((targeted) =>
        YES_NO.flatMap((pointed) => YES_NO.flatMap((speaking) => YES_NO.map((bodiless) => ({ kind, condition, own, targeted, pointed, speaking, bodiless })))),
      ),
    ),
  ),
);

describe('which plaques a body shows', () => {
  it('shows none for the player themselves or for a nightmare driven off, whatever is so of them', () => {
    const bare = BODIES.filter((body) => body.own || (body.kind === 'monster' && body.condition === 'fallen'));
    expect(bare.length).toBeGreaterThan(0);
    for (const body of bare) expect(plaquesOf(body), JSON.stringify(body)).toEqual({ name: false, bar: false });
  });

  it('names anyone else only while they are the target, are pointed at, or have their model still to come, and do not speak, and bars their Health while they are hurt, but no NPC', () => {
    for (const body of BODIES.filter((candidate) => !candidate.own && !(candidate.kind === 'monster' && candidate.condition === 'fallen'))) {
      const name = (body.targeted || body.pointed || body.bodiless) && !body.speaking;
      const bar = body.condition !== 'hale' && body.kind !== 'npc';
      expect(plaquesOf(body), JSON.stringify(body)).toEqual({ name, bar });
    }
  });
});

describe("a plaque's art", () => {
  it("reads a nightmare's name by its level against the player's, and an NPC's and a dreamer's by who they are", () => {
    const own = 9;
    const nightmare = [3, 6, 9, 11, 14].map((level) => nameColor({ kind: 'monster', level }, own));
    expect(nightmare).toEqual([LEVEL_COLORS.gray, LEVEL_COLORS.green, LEVEL_COLORS.yellow, LEVEL_COLORS.orange, LEVEL_COLORS.red]);
    const others = [nameColor({ kind: 'npc' }, own), nameColor({ kind: 'peer', level: 14 }, own), nameColor({ kind: 'summon', level: 3 }, own)];
    expect(others).toEqual(['#bfe9ff', '#fff7e4', '#fff7e4']);
  });

  it('fills a bar by whole pixels, none at nothing alone and all of them only close to the whole', () => {
    const whole = barFill(1);
    expect([0, 0.001, 0.01, 0.5, 0.98, 1, 1.2].map(barFill)).toEqual([0, 1, 1, Math.round(whole / 2), whole - 1, whole, whole]);
  });

  it('paints the bar in the color of its band, and only its ground once empty', () => {
    const paintedOn = recordCanvases();
    const fills = (fill: number) => paintedOn(renderHealthBar({ fill, color: HEALTH_COLORS.hurt }).canvas).fills.map(({ color }) => color);
    expect(fills(12)).toEqual(['#15121c', HEALTH_COLORS.hurt]);
    expect(fills(0)).toEqual(['#15121c']);
  });

  it('cuts an endless name off before it is measured and drawn', () => {
    const paintedOn = recordCanvases();
    const endless = 'ü'.repeat(5000);
    const { canvas, widthPixels } = renderName({ text: endless, color: '#fff7e4' });
    expect(utf8ByteLength(paintedOn(canvas).texts[0]!.text)).toBeLessThanOrEqual(PROTOCOL_BYTE_CAPS.identifier);
    expect(widthPixels).toBeLessThan(1000);
  });
});
