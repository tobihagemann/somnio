import { OUTDOOR_SPACE_ID, clamp, closestOnRect } from '@somnio/core';
import type { Point } from '@somnio/core';
import { TAP_SLOP_PX } from '@/client';
import { outdoorDoorOf } from './mapMarks';
import { t } from '@/i18n';
import { wheelDeltaToZoomDelta } from '@/scene/cameraRig';
import { hideFist, showFist } from './cursors';
import { element, isHidden, smallButton } from './dom';
import { HUDWindow } from './hudWindows';
import { MapCanvas } from './mapCanvas';
import type { MapTip } from './mapCanvas';
import { NORTH_TURN, groundAt, markPicture, nearSeenGround, seenBounds } from './mapPainter';
import type { MapPainter, MapState, PaintedMap, Point2D } from './mapPainter';

/** How many px a meter has as the map opens, on a mouse and on a finger, and between which bounds the wheel and a pinch take it. */
const PIXELS_PER_METER = { mouse: 4.6, finger: 3.4, least: 1.6, most: 16 } as const;

/** How fast the wheel zooms: a notch by about a fifth. */
const WHEEL_GAIN = 0.057;

/** How many times their size the marks are drawn. */
const MARK_SCALE = 1.15;

/** How large the spot is a mark's tip stands over, in px, and how long a tapped mark says what it is. */
const TIP_SPOT_PX = 18;
const TAPPED_SHOWN_MS = 4000;

/** The least span a pinch is measured by, in px, so two fingers that all but meet do not throw the map. */
const LEAST_SPAN_PX = 20;

/** How far from the ground seen the map's middle may be dragged, as a share of half the map's shorter side, so some of it always shows. */
const LEAVES_LAND_SHARE = 0.8;

/** Which ground lies in the map's middle, and how large it is drawn. */
interface Look {
  middle: Point;
  pixelsPerMeter: number;
}

/** A point of the map a pointer is at, in px from the map's middle, and the map's place on the page then. */
interface Pointed {
  at: Point2D;
  box: DOMRect;
}

/**
 * The big map: every land the dreamer has seen ground of, by its name, and the cloud over the rest, under
 * the marks the small map shows. It opens round the player, a drag moves it, and the wheel or a pinch zooms
 * it about the pointer. A player in a room stands at the door outdoors the room is reached by.
 */
export class MapWindow {
  readonly window: HUDWindow;
  private readonly painter: MapPainter;
  private readonly coarse: boolean;
  private readonly now: () => number;
  private readonly canvas: MapCanvas;
  /** What the map shows, `undefined` until it is painted after it opened. */
  private look: Look | undefined;
  /** Whether the player moved or zoomed the map since it was painted, which the next frame shows at once. */
  private moved = false;
  /** How far, in meters, the map was last to go on past where it stopped. The drag under way alone adds it, so a slow one still gets over a gap between two lands. */
  private past: Point = { x: 0, z: 0 };
  /** How large the map is laid out, `undefined` until it is measured again. */
  private size: { width: number; height: number } | undefined;
  /** The state last shown, and where the player stands in it. */
  private shown: { seen: MapState['seen']; self: Point } | undefined;
  /** Where on the page each pointer held down on the map is, the last two of which zoom it. */
  private readonly down = new Map<number, Point2D>();
  /** Where on the page a finger's or a pen's press began that has neither slid nor met another. */
  private tap: { pointerId: number; from: Point2D } | undefined;
  /** Where a mouse rests, and where a finger tapped last. */
  private pointer: Pointed | undefined;
  private tapped: (Pointed & { untilMs: number }) | undefined;

  constructor(painter: MapPainter, coarse: boolean, onClose: () => void, now: () => number, signal: AbortSignal) {
    this.painter = painter;
    this.coarse = coarse;
    this.now = now;
    this.canvas = new MapCanvas(painter, 'hud-world-map__ground cursor-open');
    const north = element('span', { className: 'hud-world-map__north', attributes: { 'aria-hidden': 'true' }, children: [element('span', { text: 'N' })] });
    north.style.setProperty('--hud-north', `${NORTH_TURN}rad`);
    const keys: [Parameters<typeof markPicture>[0], string][] = [
      ['self', t('You')],
      ['dreamer', t('Dreamers')],
      ['person', t('Townsfolk')],
      ['door', t('Doors')],
      ['drop', t('Your drops')],
      ['nightmare', t('Nightmares of your quest')],
      ['area', t('Where your quest leads')],
    ];
    const legend = element('ul', {
      className: 'hud-world-map__legend',
      children: keys.map(([look, name]) => element('li', { children: [markPicture(look), element('span', { text: name })] })),
    });
    this.window = new HUDWindow(t('Map'), onClose, [
      element('div', { className: 'hud-world-map', children: [this.canvas.node, north] }),
      element('div', { className: 'hud-world-map__foot', children: [legend, smallButton(t('Find me'), () => this.findPlayer())] }),
    ]);
    this.window.root.classList.add('hud-window--map');
    this.listen(signal);
  }

  /** The map as last shown, `undefined` until it is after it opened. */
  get painted(): PaintedMap | undefined {
    return this.look === undefined ? undefined : this.canvas.painted;
  }

  /** Paints the map while it is open, where what it shows changed. `state` is `undefined` while the player is placed nowhere, which leaves the map as it was. */
  tick(nowMs: number, state: MapState | undefined): void {
    if (state === undefined || isHidden(this.window.root) || !(this.moved || this.canvas.isDue(nowMs))) return;
    const { spaceId, seen } = state;
    const self = spaceId === OUTDOOR_SPACE_ID ? state.self.at : outdoorDoorOf(spaceId)?.at;
    const resized = this.size === undefined;
    const size = (this.size ??= this.measure());
    if (self === undefined || size === undefined) return;
    this.shown = { seen, self };
    if (resized && this.look !== undefined) this.showAround(this.look.middle, this.look.pixelsPerMeter);
    this.look ??= { middle: self, pixelsPerMeter: this.coarse ? PIXELS_PER_METER.finger : PIXELS_PER_METER.mouse };
    this.moved = false;
    const marks = { ...this.painter.marksOf(state), self: { at: self, facing: state.self.facing } };
    this.canvas.show({ spaceId: OUTDOOR_SPACE_ID, ...this.look, ...size, round: false, markScale: MARK_SCALE, named: true }, marks, nowMs);
  }

  /**
   * What the marks say under a resting mouse, or for a while where a finger tapped, and where on the page. The
   * map itself names its lands. The gauntlet points while they say something, and is open to drag the map otherwise.
   */
  tip(): MapTip | undefined {
    const tip = this.pointedTip();
    this.canvas.node.classList.toggle('cursor-point', tip !== undefined);
    this.canvas.node.classList.toggle('cursor-open', tip === undefined);
    return tip;
  }

  private pointedTip(): MapTip | undefined {
    if (this.tapped !== undefined && this.now() >= this.tapped.untilMs) this.tapped = undefined;
    const pointed = this.pointer ?? this.tapped;
    if (pointed === undefined || isHidden(this.window.root)) return undefined;
    const said = this.canvas.painted?.marksAt(pointed.at);
    if (said === undefined) {
      // Nothing was tapped, or it moved off, and what comes there later was not pointed at.
      this.tapped = undefined;
      return undefined;
    }
    const { left, top, width, height } = pointed.box;
    const box = {
      left: left + width / 2 + said.at.x - TIP_SPOT_PX / 2,
      top: top + height / 2 + said.at.y - TIP_SPOT_PX / 2,
      width: TIP_SPOT_PX,
      height: TIP_SPOT_PX,
    };
    return { tip: said.says, box };
  }

  /** Lets go of the map as its window closes, so it opens round the player again. */
  closed(): void {
    this.letGo();
    this.look = undefined;
    this.size = undefined;
    this.pointer = undefined;
    this.tapped = undefined;
  }

  private listen(signal: AbortSignal): void {
    const { node } = this.canvas;
    const watch = new ResizeObserver(() => {
      this.size = undefined;
      this.moved = true;
      // Where on the map they are is told anew by the next move.
      this.pointer = undefined;
      this.tapped = undefined;
    });
    watch.observe(node);
    signal.addEventListener('abort', () => watch.disconnect());
    node.addEventListener('pointerdown', (event) => this.press(event));
    node.addEventListener('pointermove', (event) => {
      if (event.pointerType !== 'touch' && this.down.size === 0) this.pointer = this.pointedBy(event);
    });
    node.addEventListener('pointerleave', () => {
      this.pointer = undefined;
    });
    node.addEventListener(
      'wheel',
      (event) => {
        event.preventDefault();
        const { at } = this.pointedBy(event);
        this.hold(at, at, Math.exp(-wheelDeltaToZoomDelta(event.deltaY, event.deltaMode) * WHEEL_GAIN));
      },
      { passive: false },
    );
    window.addEventListener('pointermove', (event) => this.slide(event), { signal });
    window.addEventListener('pointerup', (event) => this.release(event), { signal });
    window.addEventListener('pointercancel', (event) => this.release(event), { signal });
    // A window that loses the focus may never see the press let go.
    window.addEventListener('blur', () => this.letGo(), { signal });
  }

  private press(event: PointerEvent): void {
    if (event.button !== 0) return;
    const at = onPage(event);
    this.tap = this.down.size === 0 && event.pointerType !== 'mouse' ? { pointerId: event.pointerId, from: at } : undefined;
    this.past = { x: 0, z: 0 };
    this.down.set(event.pointerId, at);
    this.pointer = undefined;
    this.tapped = undefined;
    showFist(event.pointerType);
  }

  /** Drags the map by one pointer, and by two zooms it as well, the ground under them staying there. */
  private slide(event: PointerEvent): void {
    if (!this.down.has(event.pointerId)) return;
    const at = onPage(event);
    if (this.tap !== undefined && apart(at, this.tap.from) > TAP_SLOP_PX) this.tap = undefined;
    const before = this.grip();
    this.down.set(event.pointerId, at);
    const after = this.grip();
    const box = this.canvas.node.getBoundingClientRect();
    this.hold(fromMiddle(box, before.middle), fromMiddle(box, after.middle), after.span / before.span, this.past);
  }

  private release(event: PointerEvent): void {
    if (!this.down.delete(event.pointerId)) return;
    if (event.type === 'pointerup' && this.tap?.pointerId === event.pointerId) {
      this.tapped = { ...this.pointedBy(event), untilMs: this.now() + TAPPED_SHOWN_MS };
    }
    this.tap = undefined;
    if (this.down.size > 0) return;
    hideFist();
    // A mouse let go over the map rests there, and no move says so.
    if (event.type === 'pointerup' && event.pointerType !== 'touch' && event.target === this.canvas.node) this.pointer = this.pointedBy(event);
  }

  private letGo(): void {
    if (this.down.size === 0) return;
    this.down.clear();
    this.tap = undefined;
    hideFist();
  }

  /** Where on the page the last two pointers held down are together, and how far apart. */
  private grip(): { middle: Point2D; span: number } {
    const [first, second] = [...this.down.values()].slice(-2) as [Point2D, Point2D?];
    if (second === undefined) return { middle: first, span: LEAST_SPAN_PX };
    return { middle: { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 }, span: Math.max(LEAST_SPAN_PX, apart(first, second)) };
  }

  /** Moves the ground at one point of the map to another, zoomed there by `factor`, and `past` meters on. */
  private hold(from: Point2D, to: Point2D, factor: number, past?: Point): void {
    if (this.look === undefined) return;
    const held = groundAt(this.look, from);
    const pixelsPerMeter = clamp(this.look.pixelsPerMeter * factor, PIXELS_PER_METER.least, PIXELS_PER_METER.most);
    this.showAround(groundAt({ middle: held, pixelsPerMeter }, { x: -to.x, y: -to.y }), pixelsPerMeter, past);
  }

  private findPlayer(): void {
    if (this.shown !== undefined && this.look !== undefined) this.showAround(this.shown.self, this.look.pixelsPerMeter);
  }

  /** Shows the ground round a point and `past` meters on, kept to the ground seen, so it is never all dragged out of the map. */
  private showAround({ x, z }: Point, pixelsPerMeter: number, past: Point = { x: 0, z: 0 }): void {
    const size = (this.size ??= this.measure());
    if (size === undefined) return;
    // The ground moves from under where a finger tapped.
    this.tapped = undefined;
    const { seen } = this.shown!;
    const wanted = closestOnRect({ x: x + past.x, z: z + past.z }, seenBounds(seen));
    const leaves = (LEAVES_LAND_SHARE * Math.min(size.width, size.height)) / 2 / pixelsPerMeter;
    const middle = nearSeenGround(seen, wanted, leaves);
    this.past = { x: wanted.x - middle.x, z: wanted.z - middle.z };
    this.look = { middle, pixelsPerMeter };
    this.moved = true;
  }

  private measure(): { width: number; height: number } | undefined {
    const { clientWidth: width, clientHeight: height } = this.canvas.node;
    return width === 0 || height === 0 ? undefined : { width, height };
  }

  private pointedBy(event: MouseEvent): Pointed {
    const box = this.canvas.node.getBoundingClientRect();
    return { at: fromMiddle(box, onPage(event)), box };
  }
}

function onPage({ clientX, clientY }: MouseEvent): Point2D {
  return { x: clientX, y: clientY };
}

/** A point of the page, in px from the middle of a map laid out in `box`. */
function fromMiddle(box: DOMRect, { x, y }: Point2D): Point2D {
  return { x: x - box.left - box.width / 2, y: y - box.top - box.height / 2 };
}

function apart(a: Point2D, b: Point2D): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}
