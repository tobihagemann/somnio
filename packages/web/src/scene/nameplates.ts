import { conColorOf } from '@somnio/core';
import type { ConColor, WorldEntityKind } from '@somnio/core';
import { PROTOCOL_BYTE_CAPS, truncateToUTF8Bytes } from '@somnio/protocol';
import type { Condition } from '@somnio/protocol';
import { drivenOff } from '@/client/clientWorld';
import { gameFont } from '@/ui/fonts';
import { OVERLAY_PIXELS_PER_CSS_PIXEL, OVERLAY_RASTER_SCALE, measureTextWidth, rasterCanvas } from './overlayArt';
import type { RasterArt } from './overlayArt';

/**
 * What hangs under a body's feet: a name for the few a player looks at or listens to, and a bar of
 * their Health under it for anyone hurt. A body with neither draws nothing.
 */

/** Which of the two a body's plate shows, or `undefined` for a body that shows neither. The player's own and a nightmare driven off never have one. */
export function plateOf(body: {
  kind: WorldEntityKind;
  condition: Condition;
  own: boolean;
  targeted: boolean;
  pointed: boolean;
  speaking: boolean;
}): { name: boolean; bar: boolean } | undefined {
  if (body.own || drivenOff(body)) return undefined;
  const name = body.targeted || body.pointed || body.speaking;
  const bar = body.kind !== 'npc' && body.condition !== 'hale';
  return name || bar ? { name, bar } : undefined;
}

/** The color of a Health bar by the band its share stands in. A fallen body's bar is empty, so its color never shows. */
export const HEALTH_COLORS: Readonly<Record<Condition, string>> = {
  hale: '#58b947',
  grazed: '#86c94a',
  wounded: '#f2d13f',
  hurt: '#f2913a',
  failing: '#e2443a',
  fallen: '#e2443a',
};

/** The color of a nightmare's level against the player's (`conColorOf`), in its name in the world and on the HUD. */
export const LEVEL_COLORS: Readonly<Record<ConColor, string>> = {
  gray: '#a5a5a5',
  green: '#7fe05c',
  yellow: '#ffe352',
  orange: '#ff9c3f',
  red: '#ff5d50',
};

const NPC_COLOR = '#bfe9ff';
const DREAMER_COLOR = '#fff7e4';

/** The color a body's name is drawn in. A level is read against the player's for a nightmare alone. */
export function nameColor({ kind, level }: { kind: WorldEntityKind; level?: number | undefined }, ownLevel: number): string {
  if (kind === 'npc') return NPC_COLOR;
  return kind === 'monster' && level !== undefined ? LEVEL_COLORS[conColorOf(level, ownLevel)] : DREAMER_COLOR;
}

/** What a plate's art is drawn from, so two that compare alike look alike. */
export interface Nameplate {
  name: { text: string; color: string } | undefined;
  /** `fill` is in whole pixels, up to `BAR.fillWidth`. */
  bar: { fill: number; color: string } | undefined;
}

/** Every size here is in CSS pixels as an overlay is drawn at its smallest, which it is in most windows. */
const NAME = { fontSize: 17, weight: 600, edgeWidth: 2, glow: 3, margin: 4 } as const;
const BAR = { width: 54, height: 7, padding: 1.5, rim: 1, belowBaseline: 5, fillWidth: 51 } as const;
const DARK = '#15121c';
const RIM_COLOR = 'rgb(255 255 255 / 0.25)';

/** How much of a Health bar a share fills, in whole pixels. Whoever still stands has at least one. */
export function barFill(share: number): number {
  return share <= 0 ? 0 : Math.max(1, Math.round(Math.min(share, 1) * BAR.fillWidth));
}

/** A plate's art, and how far under the plate's top edge it starts: a bare bar keeps the place it has under a name. */
export interface NameplateArt extends RasterArt {
  topPixels: number;
}

/**
 * The name in the title font inside a dark edge, over a Health bar on a dark ground with a light rim.
 *
 * The name is byte-clamped before measuring, so a hostile server cannot drive an enormous
 * supersampled bitmap off a pathological name.
 */
export function renderNameplate({ name, bar }: Nameplate): NameplateArt {
  const titleFont = gameFont('title');
  const font = `${NAME.weight} ${NAME.fontSize}px ${titleFont.family}`;
  const text = name === undefined ? '' : truncateToUTF8Bytes(name.text, PROTOCOL_BYTE_CAPS.identifier);
  const baseline = NAME.margin + titleFont.baseline(NAME.fontSize);
  const barTop = baseline + BAR.belowBaseline;
  const barWidth = BAR.width + 2 * BAR.rim;
  const top = name === undefined ? barTop : 0;
  const width = Math.max(name === undefined ? 0 : measureTextWidth(text, font) + 2 * NAME.margin, bar === undefined ? 0 : barWidth);
  const height = (bar === undefined ? titleFont.lineBoxHeight(NAME.fontSize) + 2 * NAME.margin : barTop + BAR.height + 2 * BAR.rim) - top;
  const widthPixels = Math.ceil(width * OVERLAY_PIXELS_PER_CSS_PIXEL);
  const heightPixels = Math.ceil(height * OVERLAY_PIXELS_PER_CSS_PIXEL);
  const { canvas, context } = rasterCanvas(widthPixels, heightPixels);
  if (context !== null) {
    context.scale(OVERLAY_PIXELS_PER_CSS_PIXEL, OVERLAY_PIXELS_PER_CSS_PIXEL);
    const middle = widthPixels / OVERLAY_PIXELS_PER_CSS_PIXEL / 2;
    if (name !== undefined) paintName(context, text, name.color, font, middle, baseline);
    if (bar !== undefined) paintBar(context, bar, middle - barWidth / 2, barTop - top);
  }
  return { canvas, widthPixels, heightPixels, topPixels: top * OVERLAY_PIXELS_PER_CSS_PIXEL };
}

function paintName(context: CanvasRenderingContext2D, text: string, color: string, font: string, middle: number, baseline: number): void {
  context.font = font;
  context.textBaseline = 'alphabetic';
  context.textAlign = 'center';
  context.lineJoin = 'round';
  context.lineWidth = NAME.edgeWidth;
  context.strokeStyle = DARK;
  // A shadow's blur ignores the context's scale.
  context.shadowBlur = NAME.glow * OVERLAY_PIXELS_PER_CSS_PIXEL * OVERLAY_RASTER_SCALE;
  context.shadowColor = DARK;
  context.strokeText(text, middle, baseline);
  context.shadowColor = 'transparent';
  context.fillStyle = color;
  context.fillText(text, middle, baseline);
}

function paintBar(context: CanvasRenderingContext2D, { fill, color }: { fill: number; color: string }, left: number, top: number): void {
  const { width, height, padding, rim } = BAR;
  context.strokeStyle = RIM_COLOR;
  context.lineWidth = rim;
  context.strokeRect(left + rim / 2, top + rim / 2, width + rim, height + rim);
  context.fillStyle = DARK;
  context.fillRect(left + rim, top + rim, width, height);
  if (fill === 0) return;
  context.fillStyle = color;
  context.fillRect(left + rim + padding, top + rim + padding, fill, height - 2 * padding);
}
