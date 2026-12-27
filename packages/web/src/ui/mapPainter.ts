import {
  OUTDOOR_SPACE_ID,
  SEEN_CELL_METERS,
  TOWN_SECTOR,
  cellMiddles,
  closestOnRect,
  distance,
  distanceToRect,
  hasSeenGround,
  hash2,
  rectCenter,
  rectDistance,
  sectorRect,
  seenCellsOf,
  seenGrid,
  widenedRect,
} from '@somnio/core';
import type { Point, Rect, Sector, SeenGround } from '@somnio/core';
import { dotsOf, questMarks, saidTogether, seenSectorAt, spaceOf, standingMarks } from './mapMarks';
import type { MapArea, MapBodies, MapDot, MapGround, MapPin, MapQuestReader, MarkTip, PinMarker, QuestMarks, StandingMarks } from './mapMarks';
import { ORTHO_RIG, worldMovement } from '@/scene/cameraRig';
import { QUEST_MARKS, recolored } from '@/scene/questMarkers';
import { gameFont } from './fonts';
import { placeName } from './placeNames';

/**
 * Paints a map of the committed world into a canvas: the pictures of the lands the dreamer has seen or
 * of the room the map shows, the cloud over what they have not seen, and what `mapMarks.ts` marks, all
 * turned as the camera shows the world. A point of a map is counted in CSS px from its middle.
 */

/** What the maps show of the session. */
export interface MapState extends MapGround, MapQuestReader, MapBodies {
  self: MapSelf;
  /** How far night has fallen outdoors, 0 to 1, whatever space the player is in. */
  night: number;
}

/** The player's arrow, `facing` in degrees. */
interface MapSelf {
  at: Point;
  facing: number;
}

/** Every mark of a state, those of other spaces than the one a map shows among them. */
export interface MapMarks {
  ground: MapGround;
  self: MapSelf;
  dots: readonly MapDot[];
  pins: readonly MapPin[];
  areas: readonly MapArea[];
}

/** What a map shows: which space, round which point, how large, and how many times their size its marks are drawn. */
export interface MapView {
  spaceId: string;
  middle: Point;
  pixelsPerMeter: number;
  width: number;
  height: number;
  /** Whether the map is a disc, which holds a pin past its rim at the rim. */
  round: boolean;
  markScale: number;
  /** Whether the lands with ground seen are named, each over its middle. */
  named: boolean;
}

/** What a map says at a point, and where on the map: at the mark, or for an area or a land at the point itself. */
export interface MapSaid {
  says: MarkTip;
  at: Point2D;
}

/** A point of a map, in CSS px. */
export interface Point2D {
  x: number;
  y: number;
}

/** How far north lies from the top of the screen, clockwise in radians. */
export const NORTH_TURN = (ORTHO_RIG.yawDegrees * Math.PI) / 180;

/** How far each picture laps past its land's edge, in CSS px, so the cloud shows through no seam between two lands on a turned map. */
const PICTURE_LAP_PIXELS = 0.75;
const CLOUD_PIXELS_PER_METER = 2;
/** How far past the lands the canvases of the cloud reach at the least, in meters. Within that the cloud can be cut and hides an area under it. */
const CLOUD_MARGIN_METERS = 24;
/** How often the cloud's texture repeats, in meters: its 256 px. */
const CLOUD_PERIOD_METERS = 256 / CLOUD_PIXELS_PER_METER;
/** How far each copy of the whole cloud laps over the next, in meters, so no line shows between them. */
const CLOUD_LAP_METERS = 0.5;
/** How many cells one draw cuts from the cloud, as a dreamer who has seen every land has over 6,000 at login. */
const CUTS_PER_DRAW = 1500;
const CLOUD_PICTURES = { day: '/assets/Maps/cloud.webp', night: '/assets/Maps/cloud-night.webp' } as const;
/** In how many steps the cloud goes from its day's look to its night's, each too small to see and painted once. */
const CLOUD_SHADES = 32;

/** What a ground without its picture and the cloud without its own are filled with, and what lies round a room. */
const PLAIN = { land: '#76835f', room: '#6d6570', cloud: '#dbe1ee', cloudByNight: '#696b8a', void: '#15121c' } as const;

/** The dark rim round every mark, and what each is filled with. */
const OUTLINE = '#15121c';
const DOT_COLORS: Readonly<Record<MapDot['look'], string>> = {
  door: '#f3d9a4',
  person: '#fff3d6',
  drop: '#ffd65c',
  dreamer: '#8fd0ff',
  fallen: '#8fd0ff',
  nightmare: '#e0563f',
  hunter: '#ff4a3c',
};
const DOT_RADII: Readonly<Record<MapDot['look'], number>> = { door: 3.8, person: 3.2, drop: 4, dreamer: 4, fallen: 3.6, nightmare: 3.8, hunter: 3.8 };
const AREA = { fill: 'rgb(255 214 92 / 0.2)', line: 'rgb(255 224 130 / 0.9)', lineWidth: 1.6 } as const;

/** How large a pin is drawn, how far inside a disc's rim one past it is held, and how far from its middle a dot answers a pointer, as an area does at the least. */
const PIN_PIXELS = 20;
const RIM_PIXELS = 11;
const DOT_REACH_PIXELS = 9;
/** How many further marks under the pointer a tip names after the nearest. */
const OTHERS_NAMED = 5;

/** A land's name: how large, in px, how far over the land's middle, or under it where a pin is in the way, as a share of its depth, and how far two names stand apart at the least, in px. */
const NAME = { size: 17, awayShare: 0.24, apart: 6, ink: '#fff7e4', halo: 'rgb(21 18 28 / 0.9)' } as const;

/** How large a mark is pictured for a legend, in px, and how many device px each of them has. */
const PICTURED = { size: 18, ratio: 3 } as const;

/** The soft disc that lifts the cloud from a seen cell, this many cells in radius, a little more or less from cell to cell, so the cloud's edge shows no grid. */
const CUT = { least: 1.35, spread: 0.75, whole: 0.35, stampPixels: 32 } as const;
const CUT_REACH_METERS = SEEN_CELL_METERS * (CUT.least + CUT.spread);

export class MapPainter {
  private readonly pictures = new Map<string, { image: HTMLImageElement; ready: boolean }>();
  private readonly pinArt = new Map<PinMarker, CanvasImageSource>();
  private readonly cloud: Cloud;
  private standing: { spaceId: string; seen: SeenGround; marks: StandingMarks } | undefined;
  private led: (MapGround & MapQuestReader & { marks: QuestMarks }) | undefined;
  private changes = 0;

  constructor() {
    this.cloud = new Cloud(
      (look) => this.picture(CLOUD_PICTURES[look]),
      () => this.drawAnew(),
    );
    // Asked for at once, so the first map finds them here.
    for (const url of Object.values(CLOUD_PICTURES)) this.picture(url);
  }

  /** Counts up with every change of what a map draws besides its view and the marks that move, such as a picture that came in, ground seen, cloud still to be cut, a shade of night, or a quest moved. */
  get revision(): number {
    return this.changes;
  }

  /** Lets go of every picture kept on a canvas of its own. The browser hands back a canvas whose context it lost blank, and says so with `contextrestored`. */
  drawAnew(): void {
    this.cloud.forget();
    this.pinArt.clear();
    this.changes += 1;
  }

  marksOf(state: MapState): MapMarks {
    const { spaceId, seen, quests, role, people, self, night } = state;
    if (this.cloud.setNight(night)) this.changes += 1;
    if (this.standing === undefined || this.standing.spaceId !== spaceId || this.standing.seen !== seen) {
      this.standing = { spaceId, seen, marks: standingMarks(state) };
      this.changes += 1;
    }
    const { led } = this;
    if (led === undefined || led.spaceId !== spaceId || led.seen !== seen || led.quests !== quests || led.role !== role || led.people !== people) {
      this.led = { spaceId, seen, quests, role, people, marks: questMarks(state, state) };
      this.changes += 1;
    }
    const { pins, areas, asked } = this.led!.marks;
    return { ground: { spaceId, seen }, self, dots: dotsOf(state, this.standing.marks, { asked }, state), pins, areas };
  }

  /** Draws the map at `ratio` device px a CSS px, a hunter's mark pulsing with `nowMs`. */
  paint(canvas: HTMLCanvasElement, ratio: number, { view, marks, areas, dots, pins }: PaintedMap, nowMs: number): void {
    const [width, height] = [Math.round(view.width * ratio), Math.round(view.height * ratio)];
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    const context = canvas.getContext('2d');
    if (context === null) return;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.imageSmoothingQuality = 'high';
    context.translate(view.width / 2, view.height / 2);
    context.lineJoin = 'round';
    const outdoors = view.spaceId === OUTDOOR_SPACE_ID;
    this.onGround(context, view, () => {
      fillAround(context, view.middle, groundReach(view), outdoors ? PLAIN.cloud : PLAIN.void);
      if (outdoors) this.cloud.drawWhole(context, view.middle, groundReach(view));
      const lap = PICTURE_LAP_PIXELS / view.pixelsPerMeter;
      for (const { name, rect } of shownSectors(view, marks.ground.seen))
        this.drawPicture(context, name, widenedRect(rect, lap), outdoors ? PLAIN.land : PLAIN.room);
    });
    // Under the cloud, which so hides the part of an area on ground not seen.
    for (const { mark, at } of areas) drawArea(context, at, mark.radius * view.pixelsPerMeter, view.markScale);
    if (outdoors) {
      this.onGround(context, view, () => this.cloud.drawOver(context, marks.ground.seen));
      if (!this.cloud.settled) this.changes += 1;
    }
    if (view.named) drawNames(context, view, marks);
    for (const { mark, at } of dots) drawDot(context, mark.look, at, view.markScale, nowMs);
    for (const { mark, at } of [...pins].reverse()) this.drawPin(context, mark.marker, at, view.markScale);
    drawArrow(context, onMap(view, marks.self.at), marks.self.facing, view.markScale);
  }

  /** Runs `draw` with the context's units turned to meters of the ground. */
  private onGround(context: CanvasRenderingContext2D, { middle, pixelsPerMeter }: MapView, draw: () => void): void {
    context.save();
    context.rotate(NORTH_TURN);
    context.scale(pixelsPerMeter, pixelsPerMeter);
    context.translate(-middle.x, -middle.z);
    draw();
    context.restore();
  }

  private drawPicture(context: CanvasRenderingContext2D, name: string, rect: Rect, plain: string): void {
    const picture = this.picture(`/assets/Maps/${name}.webp`);
    if (picture !== undefined) {
      drawOnRect(context, picture, rect);
      return;
    }
    context.fillStyle = plain;
    context.fillRect(rect.x, rect.z, rect.width, rect.depth);
  }

  private drawPin(context: CanvasRenderingContext2D, marker: PinMarker, at: Point2D, scale: number): void {
    let art = this.pinArt.get(marker);
    if (art === undefined) {
      const { url, recolor } = QUEST_MARKS[marker];
      const picture = this.picture(url);
      if (picture === undefined) return;
      art = recolor === undefined ? picture : recolored(picture, ...recolor);
      this.pinArt.set(marker, art);
    }
    const size = PIN_PIXELS * scale;
    context.drawImage(art, at.x - size / 2, at.y - size / 2, size, size);
  }

  /** A picture of the pack once it can be drawn with no wait, asked for on first need. One that does not load stays `undefined`. */
  private picture(url: string): HTMLImageElement | undefined {
    let picture = this.pictures.get(url);
    if (picture === undefined) {
      const image = new Image();
      const asked = { image, ready: false };
      picture = asked;
      this.pictures.set(url, picture);
      const show = (): void => {
        asked.ready = true;
        this.changes += 1;
      };
      image.onload = () => void image.decode().then(show, () => undefined);
      image.src = url;
    }
    return picture.ready ? picture.image : undefined;
  }
}

/** The marks a map shows, each where it draws them, and what they say under a pointer. */
export class PaintedMap {
  readonly areas: readonly PlacedMark<MapArea>[];
  readonly dots: readonly PlacedMark<MapDot>[];
  /** The first over the others where they meet. */
  readonly pins: readonly PlacedMark<MapPin>[];
  readonly view: MapView;
  /** Every mark of the state, those the map does not show among them. */
  readonly marks: MapMarks;

  constructor(view: MapView, marks: MapMarks) {
    this.view = view;
    this.marks = marks;
    const { areas, dots, pins } = marks;
    const { spaceId, width, height, round, markScale } = view;
    const placed = <M extends MapDot | MapPin | MapArea>(marks: readonly M[], reachOf: (mark: M) => number): PlacedMark<M>[] =>
      marks.filter(({ space }) => space === spaceId).map((mark) => ({ mark, at: onMap(view, mark.at), reach: reachOf(mark) }));
    const rim = Math.min(width, height) / 2 - RIM_PIXELS * markScale;
    const shown = ({ at }: PlacedMark): boolean =>
      round ? Math.hypot(at.x, at.y) < rim + RIM_PIXELS / 2 : Math.abs(at.x) < width / 2 && Math.abs(at.y) < height / 2;
    this.areas = placed(areas, ({ radius }) => Math.max(radius * view.pixelsPerMeter, DOT_REACH_PIXELS * markScale));
    this.dots = placed(dots, () => DOT_REACH_PIXELS * markScale).filter(shown);
    const all = placed(pins, () => (PIN_PIXELS * markScale) / 2 + 2);
    this.pins = round ? all.map((pin) => ({ ...pin, at: heldWithin(pin.at, rim) })) : all.filter(shown);
  }

  /** What the marks at the point say, the nearest first, and the areas there on ground that is seen. */
  marksAt(point: Point2D): MapSaid | undefined {
    const far = ({ at }: PlacedMark): number => Math.hypot(at.x - point.x, at.y - point.y);
    const under = (placed: PlacedMark): boolean => far(placed) <= placed.reach;
    const marks: PlacedMark[] = [...this.pins, ...this.dots].filter(under).sort((a, b) => far(a) - far(b));
    const areas = this.sectorSeenAt(point) === undefined ? [] : this.areas.filter(under);
    const found = [...marks, ...areas];
    return found.length === 0 ? undefined : { says: saidTogether(named(found.map(({ mark }) => mark.says))), at: marks[0]?.at ?? point };
  }

  /** The name of the place at the point, on ground that is seen. */
  placeAt(point: Point2D): MapSaid | undefined {
    const sector = this.sectorSeenAt(point);
    return sector === undefined ? undefined : { says: { title: placeName(sector.name), lines: [] }, at: point };
  }

  /** The sector of the space shown whose ground lies at the point, once the ground there is seen. A room is seen whole. */
  private sectorSeenAt(point: Point2D): Sector | undefined {
    return seenSectorAt({ spaceId: this.view.spaceId, seen: this.marks.ground.seen }, groundAt(this.view, point));
  }
}

/** A mark where a map draws it, and how far round it, in CSS px, a pointer is on it. */
interface PlacedMark<M extends { says: MarkTip } = { says: MarkTip }> {
  mark: M;
  at: Point2D;
  reach: number;
}

/** Which ground a map shows where, whatever its size. */
type MapPlace = Pick<MapView, 'middle' | 'pixelsPerMeter'>;

/** Where a point of the ground lies on the map. */
function onMap({ middle, pixelsPerMeter }: MapPlace, at: Point): Point2D {
  return turned({ x: (at.x - middle.x) * pixelsPerMeter, y: (at.z - middle.z) * pixelsPerMeter });
}

/** The point of the ground that lies at a point of the map. */
export function groundAt({ middle, pixelsPerMeter }: MapPlace, { x, y }: Point2D): Point {
  const { dx, dz } = worldMovement(x, y);
  return { x: middle.x + dx / pixelsPerMeter, z: middle.z + dz / pixelsPerMeter };
}

/** A step of the ground, east and south, as the screen shows it, the reverse of `worldMovement`. */
function turned({ x, y }: Point2D): Point2D {
  const [cos, sin] = [Math.cos(NORTH_TURN), Math.sin(NORTH_TURN)];
  return { x: x * cos - y * sin, y: x * sin + y * cos };
}

/** The point, or for one farther out than `rim` the point of the rim it lies behind. */
function heldWithin(at: Point2D, rim: number): Point2D {
  const far = Math.hypot(at.x, at.y);
  return far <= rim ? at : { x: (at.x * rim) / far, y: (at.y * rim) / far };
}

/** Which of the marks under one pointer a tip names: each that says something else, up to `OTHERS_NAMED` after the first. */
function named(tips: readonly MarkTip[]): MarkTip[] {
  return [...new Map(tips.map((tip) => [JSON.stringify(tip), tip])).values()].slice(0, 1 + OTHERS_NAMED);
}

/** The room of that name, as its space's coordinates lay it out, or `undefined` for the space outdoors and a room this build does not know. */
export function roomRect(spaceId: string): Rect | undefined {
  const room = spaceId === OUTDOOR_SPACE_ID ? undefined : spaceOf(spaceId).sectors[0];
  return room === undefined ? undefined : sectorRect(room);
}

const seenCellRects = new WeakMap<SeenGround, Rect[]>();

/** The rect of every seen cell, the town's always among them. */
function seenCellRectsOf(seen: SeenGround): Rect[] {
  let rects = seenCellRects.get(seen);
  if (rects === undefined) {
    rects = seenLands(seen).flatMap((land) => {
      const { columns, rows } = seenGrid(land);
      const middleOf = cellMiddles(land);
      const cells = Array.from({ length: columns * rows }, (_, index) => index).filter(seenCellsOf(seen, land));
      return cells.map((index) => widenedRect({ ...middleOf(index), width: 0, depth: 0 }, SEEN_CELL_METERS / 2));
    });
    seenCellRects.set(seen, rects);
  }
  return rects;
}

/** The rect round all the ground seen, which always holds the town. */
export function seenBounds(seen: SeenGround): Rect {
  return boundsOf(seenCellRectsOf(seen));
}

/** The point, or for one farther than `meters` from all the ground seen, the nearest to it that is not. */
export function nearSeenGround(seen: SeenGround, point: Point, meters: number): Point {
  let edge = point;
  let far = Number.POSITIVE_INFINITY;
  for (const cell of seenCellRectsOf(seen)) {
    const at = closestOnRect(point, cell);
    const away = distance(point, at);
    if (away < far) [edge, far] = [at, away];
  }
  if (far <= meters) return point;
  return { x: edge.x + ((point.x - edge.x) * meters) / far, z: edge.z + ((point.z - edge.z) * meters) / far };
}

function seenLands(seen: SeenGround): Sector[] {
  return spaceOf(OUTDOOR_SPACE_ID).sectors.filter((sector) => hasSeenGround(seen, sector));
}

/** How far from its middle the map shows ground, in meters. */
function groundReach({ width, height, pixelsPerMeter }: MapView): number {
  return Math.hypot(width, height) / 2 / pixelsPerMeter;
}

/** The sectors whose pictures the map draws: the room, or the lands in view with ground seen, and those beside them that show through the cloud's soft edge. */
function shownSectors(view: MapView, seen: SeenGround): { name: string; rect: Rect }[] {
  const reach = groundReach(view);
  const sectors = spaceOf(view.spaceId).sectors;
  const clear = sectors.filter((sector) => sector.kind === 'interior' || hasSeenGround(seen, sector)).map(sectorRect);
  return sectors
    .map((sector) => ({ name: sector.name, rect: sectorRect(sector) }))
    .filter(({ rect }) => distanceToRect(view.middle, rect) <= reach && clear.some((other) => rectDistance(rect, other) < CUT_REACH_METERS));
}

function fillAround(context: CanvasRenderingContext2D, { x, z }: Point, reach: number, style: string): void {
  context.fillStyle = style;
  context.fillRect(x - reach, z - reach, 2 * reach, 2 * reach);
}

/**
 * The cloud over what the dreamer has not seen, fixed on the ground of the whole space outdoors and some
 * way round it: whole on one canvas, and on another with each cell cut out once it is seen. Farther out,
 * copies of the whole one go on round it, as each side holds the texture a whole number of times. The day's
 * texture, with the night's over it as far as night has fallen, is laid on both once a shade rather than
 * with every paint. Filling a map with a repeating pattern beside drawing such a canvas on it took Chrome
 * 3 ms a paint for the first hundred paints. Another shade colors anew what is left of the cloud, and no
 * cell is cut again.
 */
class Cloud {
  private readonly texture: (look: CloudLook) => HTMLImageElement | undefined;
  private readonly onRestored: () => void;
  private laid: LaidCloud | undefined;
  /** How many of the `CLOUD_SHADES` the night has reached. */
  private shade = 0;
  private stamp: HTMLCanvasElement | undefined;
  /** The ground last cut out whole, and the cells cut by their sector, with what the sector was last cut out whole for (`cellsSeen`). */
  private cutFor: SeenGround | undefined;
  private readonly cut = new Map<string, { cells: Set<number>; wholeFor?: Uint8Array | 'always' }>();

  /** `texture` answers with the cloud's picture of a look once it is here, and `onRestored` hears that a canvas of the cloud came back blank. */
  constructor(texture: (look: CloudLook) => HTMLImageElement | undefined, onRestored: () => void) {
    this.texture = texture;
    this.onRestored = onRestored;
  }

  /** Lets go of the canvases, so the cloud is laid and cut anew. */
  forget(): void {
    this.laid = undefined;
    this.stamp = undefined;
    this.cutFor = undefined;
  }

  /** Takes in how far night has fallen, 0 to 1, and answers whether the cloud looks another way for it. */
  setNight(share: number): boolean {
    const shade = Math.round(share * CLOUD_SHADES);
    if (shade === this.shade) return false;
    this.shade = shade;
    return true;
  }

  /** Draws the cloud with nothing cut out as far as `reach` meters round `middle`, the context's units meters of the ground. */
  drawWhole(context: CanvasRenderingContext2D, middle: Point, reach: number): void {
    const laid = this.lay();
    if (laid === undefined) return;
    const { x, z, width, depth } = laid.rect;
    for (const left of copiesOver(x, width, middle.x, reach)) {
      for (const top of copiesOver(z, depth, middle.z, reach)) {
        drawOnRect(context, laid.whole.canvas, { x: left, z: top, width: width + CLOUD_LAP_METERS, depth: depth + CLOUD_LAP_METERS });
      }
    }
  }

  /** Draws the cloud over all but the seen ground, the context's units meters of the ground. */
  drawOver(context: CanvasRenderingContext2D, seen: SeenGround): void {
    const laid = this.lay();
    if (laid === undefined) return;
    if (this.cutFor !== seen) this.cutTo(laid, seen);
    drawOnRect(context, laid.cover.canvas, laid.rect);
  }

  /** Lays the cloud whole on both canvases, and colors it anew as a texture comes in or the night moves on. */
  private lay(): LaidCloud | undefined {
    const [day, night] = [this.texture('day'), this.shade === 0 ? undefined : this.texture('night')];
    const coat = [this.shade, day !== undefined, night !== undefined].join();
    if (this.laid?.coat === coat) return this.laid;
    if (this.laid !== undefined) {
      const { whole, cover } = this.laid;
      this.color(whole, day, night);
      // Takes the new color wherever the cloud still is, and leaves it as thin there as it was cut.
      cover.globalCompositeOperation = 'source-atop';
      cover.drawImage(whole.canvas, 0, 0);
      this.laid.coat = coat;
      return this.laid;
    }
    const rect = inWholePeriods(widenedRect(boundsOf(spaceOf(OUTDOOR_SPACE_ID).sectors.map(sectorRect)), CLOUD_MARGIN_METERS));
    const [whole, cover] = [cloudContext(rect), cloudContext(rect)];
    if (whole === null || cover === null) return undefined;
    for (const { canvas } of [whole, cover]) canvas.addEventListener('contextrestored', this.onRestored);
    this.color(whole, day, night);
    this.laid = { rect, whole, cover, coat };
    this.layCover(this.laid);
    return this.laid;
  }

  /** Fills the whole cloud with the day's look, and with the night's over it as far as night has fallen. */
  private color(whole: CanvasRenderingContext2D, day: HTMLImageElement | undefined, night: HTMLImageElement | undefined): void {
    const { width, height } = whole.canvas;
    const fill = (texture: HTMLImageElement | undefined, plain: string, share: number): void => {
      whole.globalAlpha = share;
      whole.fillStyle = (texture === undefined ? null : whole.createPattern(texture, 'repeat')) ?? plain;
      whole.fillRect(0, 0, width, height);
    };
    fill(day, PLAIN.cloud, 1);
    if (this.shade > 0) fill(night, PLAIN.cloudByNight, this.shade / CLOUD_SHADES);
  }

  private layCover({ whole, cover }: LaidCloud): void {
    cover.globalCompositeOperation = 'copy';
    cover.drawImage(whole.canvas, 0, 0);
    this.cut.clear();
    this.cutFor = undefined;
  }

  /** Whether all of the ground is cut out that `drawOver` was last handed, which takes several draws for much of it at once. */
  get settled(): boolean {
    return this.cutFor !== undefined;
  }

  /** Cuts out the ground seen since the last time, from the whole cloud for ground that lacks a cell already cut, as another dreamer's does. */
  private cutTo(laid: LaidCloud, seen: SeenGround): void {
    if (this.lacksCut(seen)) this.layCover(laid);
    laid.cover.globalCompositeOperation = 'destination-out';
    let left = CUTS_PER_DRAW;
    for (const sector of spaceOf(OUTDOOR_SPACE_ID).sectors) if (hasSeenGround(seen, sector)) left -= this.cutSector(laid, seen, sector, left);
    this.cutFor = left > 0 ? seen : undefined;
  }

  private lacksCut(seen: SeenGround): boolean {
    return spaceOf(OUTDOOR_SPACE_ID).sectors.some((sector) => {
      const cut = this.cut.get(sector.name);
      if (cut === undefined || cut.wholeFor === cellsSeen(seen, sector)) return false;
      const isCellSeen = seenCellsOf(seen, sector);
      return [...cut.cells].some((index) => !isCellSeen(index));
    });
  }

  /** Cuts out at most `most` cells of the sector, and answers how many it did. */
  private cutSector({ cover, rect }: LaidCloud, seen: SeenGround, sector: Sector, most: number): number {
    const wanted = cellsSeen(seen, sector);
    const cut = this.cut.get(sector.name) ?? { cells: new Set<number>() };
    if (cut.wholeFor === wanted) return 0;
    this.cut.set(sector.name, cut);
    this.stamp ??= softDisc();
    const { columns, rows } = seenGrid(sector);
    const middleOf = cellMiddles(sector);
    const isCellSeen = seenCellsOf(seen, sector);
    let count = 0;
    for (let index = 0; index < columns * rows && count < most; index += 1) {
      if (cut.cells.has(index) || !isCellSeen(index)) continue;
      cut.cells.add(index);
      count += 1;
      const middle = middleOf(index);
      const radius = SEEN_CELL_METERS * (CUT.least + CUT.spread * hash2(index, 0, 0));
      const [x, y] = [middle.x - radius - rect.x, middle.z - radius - rect.z];
      const size = 2 * radius * CLOUD_PIXELS_PER_METER;
      cover.drawImage(this.stamp, x * CLOUD_PIXELS_PER_METER, y * CLOUD_PIXELS_PER_METER, size, size);
    }
    // One the draw had not enough cuts left for goes on with the next.
    if (count < most) cut.wholeFor = wanted;
    return count;
  }
}

/** The sector's seen cells as an object that is another once any more are, `'always'` for a sector seen without any. */
function cellsSeen(seen: SeenGround, { name }: Sector): Uint8Array | 'always' {
  return seen.get(name) ?? 'always';
}

type CloudLook = keyof typeof CLOUD_PICTURES;

interface LaidCloud {
  rect: Rect;
  whole: CanvasRenderingContext2D;
  cover: CanvasRenderingContext2D;
  /** The shade it was last colored in, and which of its textures it had then rather than a plain color. */
  coat: string;
}

function cloudContext({ width, depth }: Rect): CanvasRenderingContext2D | null {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * CLOUD_PIXELS_PER_METER);
  canvas.height = Math.round(depth * CLOUD_PIXELS_PER_METER);
  return canvas.getContext('2d');
}

/** The rect, grown evenly round its middle until the cloud's texture fits each side a whole number of times. */
function inWholePeriods({ x, z, width, depth }: Rect): Rect {
  const grown = (side: number): number => Math.ceil(side / CLOUD_PERIOD_METERS) * CLOUD_PERIOD_METERS;
  return { x: x - (grown(width) - width) / 2, z: z - (grown(depth) - depth) / 2, width: grown(width), depth: grown(depth) };
}

/** Where along one axis the copies of something `size` long begin, one of them at `start`, that reach within `reach` of `middle`. */
function copiesOver(start: number, size: number, middle: number, reach: number): number[] {
  const first = Math.floor((middle - reach - start) / size);
  const last = Math.floor((middle + reach - start) / size);
  return Array.from({ length: last - first + 1 }, (_, index) => start + (first + index) * size);
}

function boundsOf(rects: readonly Rect[]): Rect {
  const x = Math.min(...rects.map((rect) => rect.x));
  const z = Math.min(...rects.map((rect) => rect.z));
  return { x, z, width: Math.max(...rects.map((rect) => rect.x + rect.width)) - x, depth: Math.max(...rects.map((rect) => rect.z + rect.depth)) - z };
}

/** Draws a picture of the ground over its rect, the context's units meters of the ground. */
function drawOnRect(context: CanvasRenderingContext2D, picture: CanvasImageSource, { x, z, width, depth }: Rect): void {
  context.drawImage(picture, x, z, width, depth);
}

function softDisc(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = CUT.stampPixels;
  canvas.height = CUT.stampPixels;
  const context = canvas.getContext('2d');
  if (context === null) return canvas;
  const radius = CUT.stampPixels / 2;
  const soft = context.createRadialGradient(radius, radius, radius * CUT.whole, radius, radius, radius);
  soft.addColorStop(0, 'rgb(0 0 0)');
  soft.addColorStop(1, 'rgb(0 0 0 / 0)');
  context.fillStyle = soft;
  context.fillRect(0, 0, CUT.stampPixels, CUT.stampPixels);
  return canvas;
}

/**
 * Names each land with ground seen, the town first. A name too close to one that stands already is left out.
 * All are placed whichever part of the map shows, so no name comes or goes as the map is dragged.
 */
function drawNames(context: CanvasRenderingContext2D, view: MapView, { ground, pins }: MapMarks): void {
  context.font = `600 ${NAME.size}px ${gameFont('title').family}`;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.lineWidth = 4;
  context.strokeStyle = NAME.halo;
  context.fillStyle = NAME.ink;
  const isTown = ({ name }: Sector): number => Number(name === TOWN_SECTOR);
  const pinSize = PIN_PIXELS * view.markScale;
  const pinned = pins.filter(({ space }) => space === view.spaceId).map(({ at }) => rectRound(onMap(view, at), pinSize, pinSize));
  const standing: Rect[] = [];
  for (const sector of seenLands(ground.seen).toSorted((a, b) => isTown(b) - isTown(a))) {
    const rect = sectorRect(sector);
    const middle = onMap(view, rectCenter(rect));
    const said = placeName(sector.name);
    const across = context.measureText(said).width;
    const away = NAME.awayShare * rect.depth * view.pixelsPerMeter;
    const free = [-away, away]
      .map((down) => ({ x: middle.x, y: middle.y + down }))
      .filter((at) => standing.every((other) => rectDistance(rectRound(at, across, NAME.size), other) >= NAME.apart));
    const at = free.find((place) => pinned.every((pin) => rectDistance(rectRound(place, across, NAME.size), pin) > 0)) ?? free[0];
    if (at === undefined) continue;
    standing.push(rectRound(at, across, NAME.size));
    context.strokeText(said, at.x, at.y);
    context.fillText(said, at.x, at.y);
  }
}

/** The rect of a size round a point of a map. */
function rectRound({ x, y }: Point2D, width: number, depth: number): Rect {
  return { x: x - width / 2, z: y - depth / 2, width, depth };
}

/** A mark as the maps draw it, for a legend: the player's arrow, a dot, or an area, drawn again once the browser gives the canvas back blank. */
export function markPicture(look: 'self' | 'area' | MapDot['look']): HTMLCanvasElement {
  const { size, ratio } = PICTURED;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size * ratio;
  canvas.style.width = canvas.style.height = `${size}px`;
  const draw = (): void => {
    const context = canvas.getContext('2d');
    if (context === null) return;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, size, size);
    const middle = { x: size / 2, y: size / 2 };
    context.lineJoin = 'round';
    if (look === 'self') drawArrow(context, middle, 180 + ORTHO_RIG.yawDegrees, 0.8);
    else if (look === 'area') drawArea(context, middle, 6, 1);
    else drawDot(context, look, middle, 1.15, 0);
  };
  draw();
  canvas.addEventListener('contextrestored', draw);
  return canvas;
}

function drawArea(context: CanvasRenderingContext2D, { x, y }: Point2D, radius: number, scale: number): void {
  context.beginPath();
  context.arc(x, y, radius, 0, 2 * Math.PI);
  context.fillStyle = AREA.fill;
  context.fill();
  context.lineWidth = AREA.lineWidth * scale;
  context.strokeStyle = AREA.line;
  context.stroke();
}

function drawDot(context: CanvasRenderingContext2D, look: MapDot['look'], { x, y }: Point2D, scale: number, nowMs: number): void {
  const radius = DOT_RADII[look] * scale * (look === 'hunter' ? 1.25 + 0.2 * Math.sin(nowMs / 130) : 1);
  context.lineWidth = 1.5 * scale;
  context.strokeStyle = OUTLINE;
  context.fillStyle = DOT_COLORS[look];
  context.beginPath();
  switch (look) {
    case 'door':
      context.moveTo(x - radius, y + radius);
      context.arc(x, y - radius * 0.3, radius, Math.PI, 0);
      context.lineTo(x + radius, y + radius);
      context.closePath();
      break;
    case 'nightmare':
    case 'hunter':
      context.moveTo(x, y - radius * 1.3);
      context.lineTo(x + radius * 1.3, y);
      context.lineTo(x, y + radius * 1.3);
      context.lineTo(x - radius * 1.3, y);
      context.closePath();
      break;
    case 'fallen':
      context.moveTo(x - radius, y - radius);
      context.lineTo(x + radius, y + radius);
      context.moveTo(x + radius, y - radius);
      context.lineTo(x - radius, y + radius);
      context.lineWidth = 5 * scale;
      context.stroke();
      context.lineWidth = 2.2 * scale;
      context.strokeStyle = DOT_COLORS[look];
      context.stroke();
      return;
    case 'person':
    case 'drop':
    case 'dreamer':
      context.arc(x, y, radius, 0, 2 * Math.PI);
  }
  context.stroke();
  context.fill();
}

/** The player, a white arrow the way they face. */
function drawArrow(context: CanvasRenderingContext2D, { x, y }: Point2D, facing: number, scale: number): void {
  const radians = (facing * Math.PI) / 180;
  const ahead = turned({ x: Math.sin(radians), y: Math.cos(radians) });
  context.save();
  context.translate(x, y);
  context.rotate(Math.atan2(ahead.y, ahead.x) + Math.PI / 2);
  context.scale(scale, scale);
  context.beginPath();
  context.moveTo(0, -9.2);
  context.lineTo(6.4, 7.4);
  context.lineTo(0, 3.9);
  context.lineTo(-6.4, 7.4);
  context.closePath();
  context.lineWidth = 3;
  context.strokeStyle = OUTLINE;
  context.stroke();
  context.fillStyle = '#fff';
  context.fill();
  context.restore();
}
