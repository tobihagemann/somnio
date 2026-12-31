import * as THREE from 'three';
import { SOMNIO_CONSTANTS, clamp } from '@somnio/core';
import { PROTOCOL_BYTE_CAPS, truncateToUTF8Bytes } from '@somnio/protocol';
import type { SpeechKind } from '@somnio/protocol';
import { gameFont } from '@/ui/fonts';
import type { GameFont } from '@/ui/fonts';
import { BUBBLE_TEXT_INSET, BUBBLE_TEXT_WIDTH, bubbleFont } from './speechBubbleText';

/**
 * The speech bubble and the plates of text, drawn in a top-left-origin overlay-pixel space. A plate
 * is rasterized on a canvas supersampled by 8, and the bubble is painted on the bubble layer each
 * frame. Every coordinate is authored in that space, and the text baseline is the one that needs
 * care. The bubble and the plates are laid out from the top of the **line box** (ascent + descent +
 * leading), while canvas `textBaseline: 'top'` and `'middle'` work from the **em box**. The two
 * differ by the font's internal leading, which would put every bubble line and every plate a pixel
 * or two off vertically, so both compute an explicit alphabetic baseline from the line box recorded
 * for the font in `ui/fonts.ts`.
 */

/** Texture pixels per overlay pixel. */
export const OVERLAY_RASTER_SCALE = 8;

/** World meters per pixel of overlay artwork. */
export const OVERLAY_METERS_PER_PIXEL = 0.016;

/**
 * The fewest CSS pixels an overlay pixel is drawn across, which holds a bubble's text at 16 px and a
 * drop's name at 16 px on screen however far the camera pulls back on however small a window.
 */
export const OVERLAY_MIN_SCREEN_PIXELS = 1.2;

/** For art laid out in CSS pixels as an overlay is drawn at its smallest, which it is in most windows. */
export const OVERLAY_PIXELS_PER_CSS_PIXEL = 1 / OVERLAY_MIN_SCREEN_PIXELS;

/**
 * How many times its size in meters the overlay art is drawn, under a camera of half-height `scale`
 * over a viewport `viewportHeight` CSS pixels tall: 1 while an overlay pixel is drawn across at least
 * `OVERLAY_MIN_SCREEN_PIXELS`, and just enough more to hold it there once it would be drawn smaller.
 */
export function overlayMagnification(scale: number, viewportHeight: number): number {
  const screenPixels = (OVERLAY_METERS_PER_PIXEL * viewportHeight) / (2 * scale);
  return Math.max(1, OVERLAY_MIN_SCREEN_PIXELS / screenPixels);
}

/** Gap between the feet anchor and the top of the Health bar under it, in meters. */
export const PLAQUE_FEET_GAP = 0.15;

/** Gap on the screen between the top of a head and the foot of the name over it, in meters: the back of a head shows a little over its top. */
export const NAME_HEAD_GAP = 0.08;

const BUBBLE_INK = '#2c2230';

const SPEECH_BUBBLE = {
  widthPixels: SOMNIO_CONSTANTS.speechBubbleWidthPixels,
  fontSize: SOMNIO_CONSTANTS.speechBubbleFontSize,
  lineHeight: 16,
  /** Half the stretch of the body's edge a tail leaves from. */
  tailHalfMouth: 7,
  /** Above and below the lines; the sides keep `BUBBLE_TEXT_INSET`. */
  verticalPadding: 9,
  cornerRadius: 8,
  paper: '#fbf1da',
  ink: BUBBLE_INK,
  /** `casing` is the width of an ink edge stroked under the line, so a yellow outline still reads against the world. */
  outline: {
    whisper: { lineWidth: 1.7, dash: [4.5, 3], color: BUBBLE_INK, casing: 0 },
    say: { lineWidth: 1.7, dash: [], color: BUBBLE_INK, casing: 0 },
    yell: { lineWidth: 2, dash: [], color: 'rgb(255, 222, 0)', casing: 4.8 },
  },
  /** A yell's teeth stand out from the body, tall and short in turn, one every `toothWidth` pixels along an edge. */
  burst: { toothWidth: 7.5, major: 6, minor: 3 },
} as const;

/** A line of text on a flat plate: a drop's name, a refusal. In CSS pixels as an overlay is drawn at its smallest. */
const TEXT_PLATE = { fontSize: 16, weight: 600, sidePadding: 9, verticalPadding: 2, color: 'rgb(24 22 32 / 0.78)' } as const;

/** The tag a trophy's name stands on in a plate's place, in the same pixels. Its colors are no rarity's, and not the gold of a quest. */
const TROPHY_TAG = {
  color: '#7c3d27',
  ink: '#ffe9c9',
  textLeft: 27,
  pointWidth: 9,
  skull: {
    left: 8,
    size: 17,
    /** The bone's outline, then the eyes, the nose, and the gaps between the teeth, cut out of it. */
    path:
      'M8.5 1C4.3 1 1.5 3.7 1.5 7.3C1.5 9.6 2.5 11.3 4.2 12.1V14.2Q4.2 15.6 5.6 15.6H11.4Q12.8 15.6 12.8 14.2V12.1C14.5 11.3 15.5 9.6 15.5 7.3C15.5 3.7 12.7 1 8.5 1Z' +
      'M3.7 7.9a1.9 2 0 1 0 3.8 0a1.9 2 0 1 0 -3.8 0ZM9.5 7.9a1.9 2 0 1 0 3.8 0a1.9 2 0 1 0 -3.8 0Z' +
      'M8.5 9.9L7.5 11.7H9.5ZM6.5 13.4h.9v2.2h-.9ZM9.6 13.4h.9v2.2h-.9Z',
  },
} as const;

/** The plate a pile's number stands on, in the same pixels: the text's own, with room for the picture of a coin before it, which it holds in shares of its height. */
const COIN_PLATE = { ink: '#f7f0dc', textLeft: 27, picture: { left: 0.18, top: 0.1, size: 0.8 } } as const;

export interface RasterArt {
  canvas: HTMLCanvasElement;
  /** Footprint in overlay pixels; the scene scales it into world meters. */
  widthPixels: number;
  heightPixels: number;
}

/** A point in overlay pixels from a bubble's top-left corner, `y` down. */
export interface OverlayPoint {
  x: number;
  y: number;
}

/** How far a yell's teeth stand out past the body on every side. */
function frameMargin(kind: SpeechKind): number {
  return kind === 'yell' ? SPEECH_BUBBLE.burst.major : 0;
}

/**
 * The body and the teeth of a yell. The body is as wide as its widest line with the text's inset on
 * either side. It is never narrower than three corner radii, which leaves a stretch of edge between
 * the corners for a tail to leave from, and never wider than a full line.
 */
export function speechBubbleFrameSize(lines: readonly string[], kind: SpeechKind): { width: number; height: number } {
  const widest = Math.max(0, ...lines.map((line) => measureTextWidth(line, bubbleFont(kind))));
  const body = clamp(widest + 2 * BUBBLE_TEXT_INSET, 3 * SPEECH_BUBBLE.cornerRadius, SPEECH_BUBBLE.widthPixels);
  return {
    width: body + 2 * frameMargin(kind),
    height: Math.max(lines.length, 1) * SPEECH_BUBBLE.lineHeight + 2 * SPEECH_BUBBLE.verticalPadding + 2 * frameMargin(kind),
  };
}

/** A supersampled canvas whose drawing context works in overlay-pixel units. */
export function rasterCanvas(
  widthPixels: number,
  heightPixels: number,
): {
  canvas: HTMLCanvasElement;
  context: CanvasRenderingContext2D | null;
} {
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(widthPixels * OVERLAY_RASTER_SCALE);
  canvas.height = Math.ceil(heightPixels * OVERLAY_RASTER_SCALE);
  const context = canvas.getContext('2d');
  context?.scale(OVERLAY_RASTER_SCALE, OVERLAY_RASTER_SCALE);
  return { canvas, context };
}

/** The corners of the body, clockwise from the top left. */
function balloonFrame(width: number, height: number, kind: SpeechKind, inset: number) {
  const left = inset + frameMargin(kind);
  const right = width - inset - frameMargin(kind);
  const top = inset + frameMargin(kind);
  const bottom = height - inset - frameMargin(kind);
  return {
    body: { left, top, right, bottom },
    corners: [
      { x: left, y: top },
      { x: right, y: top },
      { x: right, y: bottom },
      { x: left, y: bottom },
    ],
  };
}

/** Where a tail leaves the body. */
interface TailMouth {
  /** The edge it leaves, as an index in the order the outline walks them: top, right, bottom, left. */
  edge: number;
  /** The stretch of that edge it takes, measured from where the walk enters the edge and kept off the corners. */
  from: number;
  to: number;
  tip: OverlayPoint;
}

/**
 * `undefined` for a tip on or inside the body, which has no tail to draw. The edge is the one the
 * line from the middle to the tip crosses on the whole frame, which is how the layout's `tailTip`
 * picks the edge it points a tail straight out of. A yell's teeth make the body inside the frame
 * squatter, so judged on the body the tail would leave a neighboring edge and bend.
 */
function tailMouth(width: number, height: number, kind: SpeechKind, tip: OverlayPoint): TailMouth | undefined {
  const { body } = balloonFrame(width, height, kind, outlineInset(kind));
  const half = { x: (body.right - body.left) / 2, y: (body.bottom - body.top) / 2 };
  const dx = tip.x - width / 2;
  const dy = tip.y - height / 2;
  if (Math.abs(dx) <= half.x && Math.abs(dy) <= half.y) return undefined;
  const crossesSide = Math.abs(dx) * height >= Math.abs(dy) * width;
  const edge = crossesSide ? (dx > 0 ? 1 : 3) : dy < 0 ? 0 : 2;
  const length = crossesSide ? 2 * half.y : 2 * half.x;
  const across = crossesSide ? (dy * half.x) / Math.abs(dx) : (dx * half.y) / Math.abs(dy);
  const crossing = half[crossesSide ? 'y' : 'x'] + (edge === 0 || edge === 1 ? across : -across);
  const corner = kind === 'yell' ? SPEECH_BUBBLE.burst.toothWidth : SPEECH_BUBBLE.cornerRadius;
  const mouth = Math.min(SPEECH_BUBBLE.tailHalfMouth, length / 2 - corner);
  if (mouth <= 0) return undefined;
  const middle = clamp(crossing, corner + mouth, length - corner - mouth);
  return { edge, from: middle - mouth, to: middle + mouth, tip };
}

/**
 * The body's outline and its tail as **one** path, inset half a stroke so the border survives the
 * frame's edge. Canvas has no union of paths, and a tail stroked on its own meets the body's
 * outline as two cut-off lines that never quite join; walking the union directly needs no union.
 * A said or whispered balloon has rounded corners; a yell's bursts into teeth instead.
 */
function balloonPath(width: number, height: number, kind: SpeechKind, mouth: TailMouth | undefined): Path2D {
  const { corners } = balloonFrame(width, height, kind, outlineInset(kind));
  const bursting = kind === 'yell';
  const radius = bursting ? 0 : SPEECH_BUBBLE.cornerRadius;
  const path = new Path2D();
  corners.forEach((from, index) => {
    const to = corners[(index + 1) % corners.length]!;
    const after = corners[(index + 2) % corners.length]!;
    const along = { x: Math.sign(to.x - from.x), y: Math.sign(to.y - from.y) };
    const onward = { x: Math.sign(after.x - to.x), y: Math.sign(after.y - to.y) };
    const edgeMouth = mouth?.edge === index ? mouth : undefined;
    if (bursting) {
      burstEdge(path, from, to, along, index === 0, edgeMouth);
      return;
    }
    if (index === 0) path.moveTo(from.x + along.x * radius, from.y + along.y * radius);
    if (edgeMouth !== undefined) {
      path.lineTo(from.x + along.x * edgeMouth.from, from.y + along.y * edgeMouth.from);
      path.lineTo(edgeMouth.tip.x, edgeMouth.tip.y);
      path.lineTo(from.x + along.x * edgeMouth.to, from.y + along.y * edgeMouth.to);
    }
    path.lineTo(to.x - along.x * radius, to.y - along.y * radius);
    path.arcTo(to.x, to.y, to.x + onward.x * radius, to.y + onward.y * radius, radius);
  });
  path.closePath();
  return path;
}

/**
 * One edge of a yell's burst, starting with a tall tooth pointing diagonally out of its corner. Each
 * edge is cut into a multiple of four steps, so the tall-short rhythm meets every corner on a tall
 * tooth. Where the tail leaves the edge, the tail takes the place of the teeth.
 */
function burstEdge(
  path: Path2D,
  from: { x: number; y: number },
  to: { x: number; y: number },
  along: { x: number; y: number },
  first: boolean,
  mouth: TailMouth | undefined,
): void {
  const { toothWidth, major, minor } = SPEECH_BUBBLE.burst;
  const out = { x: along.y, y: -along.x };
  const corner = major / Math.SQRT2;
  const peak = { x: from.x + (out.x - along.x) * corner, y: from.y + (out.y - along.y) * corner };
  if (first) path.moveTo(peak.x, peak.y);
  else path.lineTo(peak.x, peak.y);
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  const segments = Math.max(4, 4 * Math.round(length / (2 * toothWidth)));
  const at = (distance: number, height: number) => ({ x: from.x + along.x * distance + out.x * height, y: from.y + along.y * distance + out.y * height });
  let mouthDrawn = mouth === undefined;
  const drawMouth = (): void => {
    if (mouthDrawn || mouth === undefined) return;
    mouthDrawn = true;
    for (const point of [at(mouth.from, 0), mouth.tip, at(mouth.to, 0)]) path.lineTo(point.x, point.y);
  };
  for (let index = 1; index < segments; index += 1) {
    const distance = (length * index) / segments;
    if (mouth !== undefined && distance > mouth.from - toothWidth / 2) {
      drawMouth();
      if (distance < mouth.to + toothWidth / 2) continue;
    }
    const point = at(distance, index % 2 === 1 ? 0 : index % 4 === 0 ? major : minor);
    path.lineTo(point.x, point.y);
  }
  drawMouth();
}

function strokeOutline(context: CanvasRenderingContext2D, path: Path2D, kind: SpeechKind): void {
  const outline = SPEECH_BUBBLE.outline[kind];
  context.lineJoin = 'round';
  context.setLineDash([...outline.dash]);
  if (outline.casing > 0) {
    context.strokeStyle = SPEECH_BUBBLE.ink;
    context.lineWidth = outline.casing;
    context.stroke(path);
  }
  context.strokeStyle = outline.color;
  context.lineWidth = outline.lineWidth;
  context.stroke(path);
  context.setLineDash([]);
}

/** How far the outline is drawn inside the frame, so a stroke survives the frame's edge. */
function outlineInset(kind: SpeechKind): number {
  const outline = SPEECH_BUBBLE.outline[kind];
  return Math.max(outline.lineWidth, outline.casing) / 2;
}

/**
 * The comic balloon, with its frame's top-left corner at the context's origin, in overlay pixels:
 * warm paper, outlined by kind as one shape with its tail ending at `tail`, and centered text in ink
 * inside it. All but the tail lies inside the frame.
 */
export function paintSpeechBubble(context: CanvasRenderingContext2D, lines: readonly string[], kind: SpeechKind, tail: OverlayPoint | undefined): void {
  const { width, height } = speechBubbleFrameSize(lines, kind);
  const balloon = balloonPath(width, height, kind, tail === undefined ? undefined : tailMouth(width, height, kind, tail));
  context.fillStyle = SPEECH_BUBBLE.paper;
  context.fill(balloon);
  strokeOutline(context, balloon, kind);
  const { body } = balloonFrame(width, height, kind, 0);
  // Marks stacked on a letter can reach far past its line; they end at the balloon's edge.
  context.save();
  context.clip(balloon);
  context.fillStyle = SPEECH_BUBBLE.ink;
  context.font = bubbleFont(kind);
  context.textBaseline = 'alphabetic';
  context.textAlign = 'center';
  const firstBaseline = body.top + SPEECH_BUBBLE.verticalPadding + gameFont('text').baseline(SPEECH_BUBBLE.fontSize);
  lines.forEach((line, index) => {
    context.fillText(line, (body.left + body.right) / 2, firstBaseline + index * SPEECH_BUBBLE.lineHeight, BUBBLE_TEXT_WIDTH);
  });
  context.restore();
}

/** A color as the scene holds it, `0xrrggbb`, as CSS writes it, so a canvas or the HUD draws the scene's own color. */
export function cssColor(color: number): string {
  return `#${color.toString(16).padStart(6, '0')}`;
}

/** A line of text in `ink` on a flat dark plate the world shows through. */
export function renderTextPlate(text: string, ink: string): RasterArt {
  return renderPlate(text, ink, TEXT_PLATE.sidePadding, paintTextPlate);
}

/** How many coins a pile holds, behind the picture of a coin, on the plate of any other text. The picture's place stays empty without it. */
export function renderCoinPlate(amount: string, picture: HTMLImageElement | undefined): RasterArt {
  return renderPlate(amount, COIN_PLATE.ink, COIN_PLATE.textLeft, (context, width, height) => {
    paintTextPlate(context, width, height);
    if (picture === undefined) return;
    const { left, top, size } = COIN_PLATE.picture;
    context.imageSmoothingQuality = 'high';
    context.drawImage(picture, height * left, height * top, height * size, height * size);
  });
}

function paintTextPlate(context: CanvasRenderingContext2D, width: number, height: number): void {
  context.fillStyle = TEXT_PLATE.color;
  context.fillRect(0, 0, width, height);
}

/** A trophy's name on a leather tag, pointed at the left, behind a small skull. */
export function renderTrophyTag(name: string): RasterArt {
  return renderPlate(name, TROPHY_TAG.ink, TROPHY_TAG.textLeft, (context, width, height) => {
    const { color, ink, pointWidth, skull } = TROPHY_TAG;
    const tag = new Path2D();
    tag.moveTo(0, height / 2);
    tag.lineTo(pointWidth, 0);
    tag.lineTo(width, 0);
    tag.lineTo(width, height);
    tag.lineTo(pointWidth, height);
    tag.closePath();
    context.fillStyle = color;
    context.fill(tag);
    context.save();
    context.translate(skull.left, (height - skull.size) / 2);
    context.fillStyle = ink;
    context.fill(new Path2D(skull.path), 'evenodd');
    context.restore();
  });
}

/**
 * A line of text `textLeft` CSS pixels from the left of what `paintGround` paints behind it.
 *
 * The text is byte-clamped before measuring, so a hostile server cannot drive an enormous
 * supersampled bitmap off a pathological name.
 */
function renderPlate(
  text: string,
  ink: string,
  textLeft: number,
  paintGround: (context: CanvasRenderingContext2D, width: number, height: number) => void,
): RasterArt {
  const clamped = truncateToUTF8Bytes(text, PROTOCOL_BYTE_CAPS.identifier);
  const titleFont = gameFont('title');
  const font = `${TEXT_PLATE.weight} ${TEXT_PLATE.fontSize}px ${titleFont.family}`;
  // The box is sized from the font's recorded line box rather than the glyph extent, so every
  // plate is as tall as the next and its text sits centered, accents and descenders or none.
  const widthPixels = Math.ceil((textLeft + measureTextWidth(clamped, font) + TEXT_PLATE.sidePadding) * OVERLAY_PIXELS_PER_CSS_PIXEL);
  const heightPixels = Math.ceil((titleFont.lineBoxHeight(TEXT_PLATE.fontSize) + 2 * TEXT_PLATE.verticalPadding) * OVERLAY_PIXELS_PER_CSS_PIXEL);
  const { canvas, context } = rasterCanvas(widthPixels, heightPixels);
  if (context !== null) {
    context.scale(OVERLAY_PIXELS_PER_CSS_PIXEL, OVERLAY_PIXELS_PER_CSS_PIXEL);
    const width = widthPixels / OVERLAY_PIXELS_PER_CSS_PIXEL;
    const height = heightPixels / OVERLAY_PIXELS_PER_CSS_PIXEL;
    paintGround(context, width, height);
    context.fillStyle = ink;
    context.font = font;
    context.textBaseline = 'alphabetic';
    context.textAlign = 'center';
    context.fillText(clamped, (textLeft + width - TEXT_PLATE.sidePadding) / 2, baselineInCenteredBox(titleFont, height, TEXT_PLATE.fontSize));
  }
  return { canvas, widthPixels, heightPixels };
}

/** How the "!" over a challenged nightmare is drawn. */
export const CHALLENGE_MARK = { fontSize: 28, edge: 3, ink: 'rgb(255, 255, 255)' } as const;

/** Overlay art as a texture, with its size in world meters. */
export interface OverlayTexture {
  texture: THREE.CanvasTexture;
  width: number;
  height: number;
}

/** Overlay art as a texture and a plane as large as it, with its foot on the origin. */
export interface FootPlate {
  texture: THREE.CanvasTexture;
  geometry: THREE.PlaneGeometry;
}

export function overlayTexture(art: RasterArt): OverlayTexture {
  const texture = new THREE.CanvasTexture(art.canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return { texture, width: art.widthPixels * OVERLAY_METERS_PER_PIXEL, height: art.heightPixels * OVERLAY_METERS_PER_PIXEL };
}

export function footPlate(art: RasterArt): FootPlate {
  const { texture, width, height } = overlayTexture(art);
  return { texture, geometry: new THREE.PlaneGeometry(width, height).translate(0, height / 2, 0) };
}

/** What an overlay plate draws with: untouched by the scene's lighting, so its painted colors stay as rasterized, and hiding nothing behind it. */
export function overlayMaterial(map: THREE.Texture | null): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, toneMapped: false });
}

/** How outlined text is drawn: bold at `fontSize` in `ink`, inside a dark edge `edge` pixels wide. */
export interface OutlinedText {
  fontSize: number;
  edge: number;
  ink: string;
}

function outlinedFont(fontSize: number): string {
  return `700 ${fontSize}px ${gameFont('title').family}`;
}

/** The overlay pixels outlined text takes, its edge included. */
export function outlinedTextSize(text: string, { fontSize, edge }: Omit<OutlinedText, 'ink'>): { width: number; height: number } {
  return {
    width: Math.max(Math.ceil(measureTextWidth(text, outlinedFont(fontSize)) + 2 * edge), 1),
    height: Math.max(Math.ceil(gameFont('title').lineBoxHeight(fontSize) + 2 * edge), 1),
  };
}

/** Paints outlined text centered in a box `width` by `height` overlay pixels from the context's origin. */
export function paintOutlinedText(context: CanvasRenderingContext2D, text: string, { fontSize, edge, ink }: OutlinedText, width: number, height: number): void {
  context.font = outlinedFont(fontSize);
  context.textBaseline = 'alphabetic';
  context.textAlign = 'center';
  context.lineJoin = 'round';
  context.lineWidth = 2 * edge;
  context.strokeStyle = '#000000';
  const baseline = baselineInCenteredBox(gameFont('title'), height, fontSize);
  context.strokeText(text, width / 2, baseline);
  context.fillStyle = ink;
  context.fillText(text, width / 2, baseline);
}

/** Bold text in `ink` inside a dark edge `edge` pixels wide, with no plate behind it, as the HUD draws its line art. */
export function renderOutlinedText(text: string, style: OutlinedText): RasterArt {
  const { width, height } = outlinedTextSize(text, style);
  const { canvas, context } = rasterCanvas(width, height);
  if (context !== null) paintOutlinedText(context, text, style, width, height);
  return { canvas, widthPixels: width, heightPixels: height };
}

/** Shared measuring canvas: creating one per plate would allocate a context per name change. */
let measuringContext: CanvasRenderingContext2D | null | undefined;

function measuringContextFor(font: string): CanvasRenderingContext2D | null {
  if (measuringContext === undefined) {
    measuringContext = document.createElement('canvas').getContext('2d');
  }
  if (measuringContext !== null) measuringContext.font = font;
  return measuringContext;
}

/** How wide `text` runs in `font`, in the pixels the font's size is given in. */
export function measureTextWidth(text: string, font: string): number {
  const context = measuringContextFor(font);
  if (context === null) return text.length * TEXT_PLATE.fontSize * 0.6;
  return context.measureText(text).width;
}

/**
 * Baseline for a line box centered in `height`.
 *
 * Not canvas `textBaseline: 'middle'` at `height / 2`: that centers the em box, leaving the text low
 * by half the difference between the two boxes.
 */
function baselineInCenteredBox(font: GameFont, height: number, fontSize: number): number {
  return (height - font.lineBoxHeight(fontSize)) / 2 + font.baseline(fontSize);
}
