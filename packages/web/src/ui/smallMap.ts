import { OUTDOOR_SPACE_ID, clamp, rectCenter } from '@somnio/core';
import { t } from '@/i18n';
import { wheelDeltaToZoomDelta } from '@/scene/cameraRig';
import { element, isHidden } from './dom';
import { MapCanvas } from './mapCanvas';
import type { MapTip } from './mapCanvas';
import { NORTH_TURN, roomRect } from './mapPainter';
import type { MapPainter, MapState, MapView, PaintedMap, Point2D } from './mapPainter';

/** How large the map stands with its ring, in px before the HUD's scale, how far round the player it shows, in meters, and how many times their size its marks are drawn. */
interface MapSize {
  ring: number;
  reachMeters: number;
  markScale: number;
}

const MOUSE: MapSize = { ring: 184, reachMeters: 30, markScale: 1 };
const FINGER: MapSize = { ring: 96, reachMeters: 24, markScale: 0.8 };

/** How far the wheel takes the reach, in meters, and how fast: a notch changes it by about a fifth. */
const WHEEL = { least: 16, most: 45, gain: 0.052 } as const;

/** What the ring's width holds of the map, whose edge lies under the ring, and of the ring's hole, both as shares. */
const GROUND_SHARE = 0.85;
const HOLE_SHARE = 0.82;
/** How far out on the ring the N stands, as a share of its width. */
const NORTH_SHARE = 0.455;

/** How tall the spot is a tip about a mark stands level with, in px. */
const TIP_SPOT_PX = 18;

/**
 * The round map at the top right: the ground round the player outdoors, and a room whole. Every tick
 * hands it the session's state, and it paints only once something it shows has changed.
 */
export class SmallMap {
  /** Opens the big map. */
  readonly root: HTMLButtonElement;
  private readonly ground: MapCanvas;
  private readonly painter: MapPainter;
  private readonly size: MapSize;
  private reachMeters: number;
  /** The space last shown. */
  private spaceId: string | undefined;
  /** Where a mouse rests, in px of the map from its middle, and the map's place on the page then, with the scale it is drawn at. */
  private pointer: { at: Point2D; box: DOMRect; scale: number } | undefined;

  constructor(painter: MapPainter, coarse: boolean, onPress: () => void) {
    this.painter = painter;
    this.size = coarse ? FINGER : MOUSE;
    this.reachMeters = this.size.reachMeters;
    this.ground = new MapCanvas(painter, 'hud-map__ground');
    const north = element('span', { className: 'hud-map__north', text: 'N' });
    north.style.left = `${50 + 100 * NORTH_SHARE * Math.sin(NORTH_TURN)}%`;
    north.style.top = `${50 - 100 * NORTH_SHARE * Math.cos(NORTH_TURN)}%`;
    this.root = element('button', {
      className: 'hud-map',
      attributes: { type: 'button', 'aria-label': t('Map') },
      children: [this.ground.node, element('span', { className: 'hud-map__ring' }), north],
    });
    this.ground.node.style.width = this.ground.node.style.height = `${100 * GROUND_SHARE}%`;
    this.root.addEventListener('click', onPress);
    this.root.addEventListener('pointermove', (event) => {
      this.pointer = event.pointerType === 'touch' ? undefined : this.pointerAt(event);
    });
    this.root.addEventListener('pointerleave', () => {
      this.pointer = undefined;
    });
    this.root.addEventListener(
      'wheel',
      (event) => {
        event.preventDefault();
        // A room is shown whole whatever the reach, so a turn there would be seen only on leaving it.
        if (this.spaceId !== OUTDOOR_SPACE_ID) return;
        const turned = wheelDeltaToZoomDelta(event.deltaY, event.deltaMode);
        this.reachMeters = clamp(this.reachMeters * Math.exp(turned * WHEEL.gain), WHEEL.least, WHEEL.most);
      },
      { passive: false },
    );
  }

  /** How wide and tall the map stands with its ring, in px before the HUD's scale. */
  get ring(): number {
    return this.size.ring;
  }

  /** The map as last shown, `undefined` while it does not show. */
  get painted(): PaintedMap | undefined {
    return isHidden(this.root) ? undefined : this.ground.painted;
  }

  /** Paints the map where what it shows changed since it was last looked at. `state` is `undefined` while the player is placed nowhere, which leaves the map as it was. */
  tick(nowMs: number, state: MapState | undefined): void {
    if (state === undefined || isHidden(this.root) || !this.ground.isDue(nowMs)) return;
    this.spaceId = state.spaceId;
    this.ground.show(this.viewOf(state), this.painter.marksOf(state), nowMs);
  }

  /**
   * What lies under a resting mouse, the marks there or else the place's name, and where on the page: as wide
   * as the map and level with the mark, so the tip beside it covers nothing of the map.
   */
  tip(): MapTip | undefined {
    if (this.pointer === undefined || isHidden(this.root)) return undefined;
    const { at, box, scale } = this.pointer;
    const { painted } = this.ground;
    const said = painted?.marksAt(at) ?? painted?.placeAt(at);
    if (said === undefined) return undefined;
    const { left, top, width, height } = box;
    return { tip: said.says, box: { left, top: top + height / 2 + said.at.y * scale - TIP_SPOT_PX / 2, width, height: TIP_SPOT_PX } };
  }

  private viewOf({ spaceId, self }: MapState): MapView {
    const width = this.size.ring * GROUND_SHARE;
    const room = roomRect(spaceId);
    const holeRadius = (this.size.ring * HOLE_SHARE) / 2;
    return {
      spaceId,
      middle: room === undefined ? self.at : rectCenter(room),
      // Every corner of a room lies within the ring.
      pixelsPerMeter: holeRadius / (room === undefined ? this.reachMeters : Math.hypot(room.width, room.depth) / 2),
      width,
      height: width,
      round: true,
      markScale: this.size.markScale,
      named: false,
    };
  }

  private pointerAt({ clientX, clientY }: PointerEvent): SmallMap['pointer'] {
    const box = this.root.getBoundingClientRect();
    if (box.width === 0) return undefined;
    const scale = box.width / this.size.ring;
    return { at: { x: (clientX - box.left - box.width / 2) / scale, y: (clientY - box.top - box.height / 2) / scale }, box, scale };
  }
}
