/**
 * The portraits of the HUD and of the screens that choose and make a dreamer: each circle, and the Character
 * window's body, is a window onto the canvas, where the in-world body itself is drawn again, after the world,
 * through a camera of its own. The body is not a copy, so whatever it does in the world the portrait shows in
 * the same frame. Only the circle of a dreamer near the player keeps a still instead (`PORTRAIT_SLOTS`).
 *
 * Each portrait has a layer, which its subject's model and the scene's lights carry. Its camera draws
 * that body, with what its hands hold, under the world's own lights retuned for the pass, and nothing
 * else: no plaque, ring, ground, or placed prop.
 * The body's materials see the same lights, so they keep the programs the world compiled for them.
 */
import * as THREE from 'three';
import { clamp } from '@somnio/core';
import { applyFrustum, directionAt } from './cameraRig';

/**
 * The frames' three circles (the player's, their target's, and its target's), `carrier`, the circle of
 * whoever a carrier's panel is of, and `body`, the Character window's whole body, drawn in a rect. Each
 * is drawn every frame it shows. `nearby` is the circle of a dreamer near the player, drawn for one frame
 * that is kept as a still, since a live one for each would cost a draw a frame.
 */
export const PORTRAIT_SLOTS = ['own', 'target', 'targetOfTarget', 'carrier', 'body', 'nearby'] as const;
export type PortraitSlot = (typeof PORTRAIT_SLOTS)[number];
export type LivePortraitSlot = Exclude<PortraitSlot, 'nearby'>;
export const LIVE_PORTRAIT_SLOTS = PORTRAIT_SLOTS.filter((slot): slot is LivePortraitSlot => slot !== 'nearby');

/**
 * The layer each portrait's camera draws. The world's camera draws layer 0 alone, which every object
 * of the world keeps. Only the sun's merge casters and capture light leave it (`sunSnapshots.ts`).
 */
export const PORTRAIT_LAYERS: Record<PortraitSlot, number> = { own: 1, target: 2, targetOfTarget: 11, carrier: 12, body: 3, nearby: 15 };

/**
 * How a portrait frames its body, in shares of the body's standing height: `frame` from the top of
 * the circle to its bottom, the top of the body `headroom` below the circle's top. A head carried
 * low, under a back that stands over it, is held at most `lowHead` under the circle's middle, and
 * the back is cut instead. A dreamer's head is framed by itself instead, in shares of its own height
 * from its bone to the top of what it wears: `headFrame` across the circle, and the top
 * `headHeadroom` below the circle's top, which leaves room for a brim the camera sees from above. As
 * the head comes down to the ground, both grow up to `lyingHeadScale` times, since a head lying across
 * the view reaches wider than it stands tall. The camera looks from `sideDegrees` round from the
 * body's front, the side that turns the face to the right of the circle, and `elevationDegrees` above,
 * or from `lyingElevationDegrees` above a body that lies, from `distance` meters off.
 */
export const PORTRAIT = {
  frame: 0.85,
  headroom: 0.06,
  lowHead: 0.2,
  headFrame: 1.6,
  headHeadroom: 0.25,
  lyingHeadScale: 1.35,
  sideDegrees: -35,
  elevationDegrees: 8,
  lyingElevationDegrees: 60,
  distance: 3,
  /** The least standing height framed by, so a body measured at nothing is not framed at a point. */
  minHeight: 0.3,
  /**
   * The portrait's key light, `keyBearingDegrees` round from the body's front (signed as `sideDegrees`
   * is) and `keyElevationDegrees` above. That puts it at the body's front-right, the viewer's left in
   * the circles and in the Character window at rest. It turns with the body and not with a camera, so
   * the Character window's turn walks round a body whose light stays put.
   */
  keyBearingDegrees: -70,
  keyElevationDegrees: 40,
  keyColor: 0xfff4e0,
  keyIntensity: 2.6,
  /** The hemisphere fill the portraits are lit with, the same at every hour and in every place. */
  fillSky: 0xdce9ff,
  fillGround: 0x74654b,
  fillIntensity: 1.1,
  /** The backdrop, light behind the head and dark at the rim, mid-toned so a dark body such as a Ghost, lit by the key, reads against it. */
  backdropCenter: 0x897f9f,
  backdropRim: 0x25202f,
} as const;

interface Vector {
  x: number;
  y: number;
  z: number;
}

/** What a portrait is aimed at: the top of the head as drawn, the feet, the standing height, and the yaw the model is turned to. */
export interface PortraitSubject {
  head: Vector;
  feet: Vector;
  height: number;
  yaw: number;
  /** How high the head's bone stands over the feet at rest; not given for a body without one. */
  headBone?: number;
  /** For a dreamer, how tall their head stands, from its bone to the top of what it wears, which the frame circles show alone. */
  headSpan?: number;
  /** For a dreamer, the way their head points as it is posed now, from its bone toward `head`; straight up by how far the body stands where not given. */
  headUp?: Vector;
}

/** Where a portrait's camera stands, what it looks at, and the half-height of what it shows, in meters. */
export interface PortraitFraming {
  eye: Vector;
  focus: Vector;
  halfHeight: number;
  /** The unit direction toward the portrait's key light, fixed to the body. */
  key: Vector;
}

/** Where a portrait's camera stands: `PORTRAIT.distance` from `focus` along `bearing` and `elevation`. */
function eyeAt(focus: Vector, bearing: number, elevation: number): Vector {
  const toward = directionAt(bearing, elevation);
  return { x: focus.x + toward.x * PORTRAIT.distance, y: focus.y + toward.y * PORTRAIT.distance, z: focus.z + toward.z * PORTRAIT.distance };
}

/**
 * The standing height a body is framed by, how far up it stands of that height, and the camera's
 * elevation in radians, eased from `PORTRAIT.lyingElevationDegrees` over a body that lies to
 * `standingElevationDegrees` over one that stands.
 */
function stance(subject: PortraitSubject, standingElevationDegrees: number): { height: number; upright: number; elevation: number } {
  const height = Math.max(subject.height, PORTRAIT.minHeight);
  const upright = clamp((subject.head.y - subject.feet.y) / height, 0, 1);
  const elevation = THREE.MathUtils.degToRad(PORTRAIT.lyingElevationDegrees + (standingElevationDegrees - PORTRAIT.lyingElevationDegrees) * upright);
  return { height, upright, elevation };
}

/** The unit direction toward the key light for a body turned `yaw`, whatever the camera. */
function keyDirection(yaw: number): Vector {
  return directionAt(yaw + THREE.MathUtils.degToRad(PORTRAIT.keyBearingDegrees), THREE.MathUtils.degToRad(PORTRAIT.keyElevationDegrees));
}

/**
 * A head-and-shoulders view three-quarters from the front of the body as it is turned, or a dreamer's
 * head alone, centered along the way it points so a head lying on the ground stays whole in the frame.
 * A body comes down as it falls, so the view eases from that to looking down at the head as the head
 * comes down.
 */
export function portraitFraming(subject: PortraitSubject): PortraitFraming {
  const { height, upright, elevation } = stance(subject, PORTRAIT.elevationDegrees);
  const span = subject.headSpan === undefined ? undefined : subject.headSpan * (1 + (PORTRAIT.lyingHeadScale - 1) * (1 - upright));
  const shown =
    span === undefined
      ? { across: PORTRAIT.frame * height, headroom: PORTRAIT.headroom * height }
      : { across: PORTRAIT.headFrame * span, headroom: PORTRAIT.headHeadroom * span };
  const lowest = subject.headBone === undefined || span !== undefined ? 0 : height - subject.headBone - PORTRAIT.lowHead * height;
  const down = Math.max(shown.across / 2 - shown.headroom, lowest);
  const up = subject.headUp ?? { x: 0, y: upright, z: 0 };
  const focus = { x: subject.head.x - up.x * down, y: subject.head.y - up.y * down, z: subject.head.z - up.z * down };
  return {
    eye: eyeAt(focus, subject.yaw + THREE.MathUtils.degToRad(PORTRAIT.sideDegrees), elevation),
    focus,
    halfHeight: shown.across / 2,
    key: keyDirection(subject.yaw),
  };
}

/**
 * How the Character window frames its body, in shares of the standing height: from the feet to the
 * top of the head, with `headroom` over the head, room for a brim the camera sees from above, and
 * `footroom` under the feet, where the places for what the hands hold cover the picture. The camera
 * looks from `sideDegrees` round from the body's front, turned on by the window's own turn, and
 * `elevationDegrees` above, or from the portrait's lying elevation above a body that lies.
 */
export const BODY_VIEW = {
  headroom: 0.1,
  footroom: 0.16,
  sideDegrees: 25,
  elevationDegrees: 10,
} as const;

/** A whole body three-quarters from the front, turned `turn` radians further round it, as the Character window shows it. */
export function bodyFraming(subject: PortraitSubject, turn: number): PortraitFraming {
  const { height, upright, elevation } = stance(subject, BODY_VIEW.elevationDegrees);
  const raised = ((BODY_VIEW.headroom - BODY_VIEW.footroom) / 2) * height * upright;
  const focus = { x: (subject.head.x + subject.feet.x) / 2, y: (subject.head.y + subject.feet.y) / 2 + raised, z: (subject.head.z + subject.feet.z) / 2 };
  return {
    eye: eyeAt(focus, subject.yaw + THREE.MathUtils.degToRad(BODY_VIEW.sideDegrees) + turn, elevation),
    focus,
    halfHeight: ((1 + BODY_VIEW.headroom + BODY_VIEW.footroom) * height) / 2,
    key: keyDirection(subject.yaw),
  };
}

/** Turns a portrait's layer on or off across a subtree. */
export function setPortraitLayer(root: THREE.Object3D, layer: number, on: boolean): void {
  root.traverse((object) => {
    if (on) object.layers.enable(layer);
    else object.layers.disable(layer);
  });
}

/** A rect on the page, in CSS pixels. */
export interface PageRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** A rect of the drawing buffer, in device pixels from its bottom-left corner, as WebGL counts them. */
export interface DeviceRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Where a rect on the page lies in the canvas's drawing buffer; `undefined` while it is empty or lies off the canvas. */
export function portraitViewport(slot: PageRect, canvas: PageRect, pixelRatio: number): DeviceRect | undefined {
  if (slot.width <= 0 || slot.height <= 0) return undefined;
  const left = Math.round((slot.left - canvas.left) * pixelRatio);
  const right = Math.round((slot.left + slot.width - canvas.left) * pixelRatio);
  const top = Math.round((slot.top - canvas.top) * pixelRatio);
  const bottom = Math.round((slot.top + slot.height - canvas.top) * pixelRatio);
  const bufferWidth = Math.floor(canvas.width * pixelRatio);
  const bufferHeight = Math.floor(canvas.height * pixelRatio);
  if (right <= 0 || bottom <= 0 || left >= bufferWidth || top >= bufferHeight) return undefined;
  return { x: left, y: bufferHeight - bottom, width: right - left, height: bottom - top };
}

/** The part of `rect` that lies inside `within`, empty where none does. */
export function visiblePart(rect: PageRect, within: PageRect): PageRect {
  const left = Math.max(rect.left, within.left);
  const top = Math.max(rect.top, within.top);
  const width = Math.max(0, Math.min(rect.left + rect.width, within.left + within.width) - left);
  const height = Math.max(0, Math.min(rect.top + rect.height, within.top + within.height) - top);
  return { left, top, width, height };
}

/** What a portrait draws: where it is framed, the part of that it draws in, and the body's framing, `undefined` for the backdrop alone. */
export interface PortraitShot {
  slot: PortraitSlot;
  viewport: DeviceRect;
  scissor: DeviceRect;
  framing: PortraitFraming | undefined;
}

/** The part of the renderer a portrait pass drives, so a test can stand in for it without WebGL. */
export type PortraitRenderer = Pick<
  THREE.WebGLRenderer,
  'autoClear' | 'shadowMap' | 'state' | 'getPixelRatio' | 'getSize' | 'setViewport' | 'setScissor' | 'setScissorTest' | 'clearDepth' | 'render'
>;

/**
 * Draws the portraits over the world just rendered. A frame's is clipped to its circle by depth: a
 * square with the circle cut out is laid at the front, a disc of backdrop at the back, and the body
 * between them draws only inside the circle. Outside it, the world drawn under the frame stays. The
 * Character window's body is framed to its whole rect, and its backdrop covers the part of it its
 * page shows.
 *
 * The world's render drew the shadow maps this frame, so they are not drawn again. It also brought
 * the scene's matrices up to date.
 */
export class PortraitPass {
  private readonly cameras: Record<PortraitSlot, THREE.OrthographicCamera>;
  private readonly clip = new THREE.Scene();
  private readonly fill = new THREE.Scene();
  private readonly clipCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly size = new THREE.Vector2();

  constructor() {
    this.cameras = {
      own: portraitCamera(PORTRAIT_LAYERS.own),
      target: portraitCamera(PORTRAIT_LAYERS.target),
      targetOfTarget: portraitCamera(PORTRAIT_LAYERS.targetOfTarget),
      carrier: portraitCamera(PORTRAIT_LAYERS.carrier),
      body: portraitCamera(PORTRAIT_LAYERS.body),
      nearby: portraitCamera(PORTRAIT_LAYERS.nearby),
    };
    const shape = new THREE.Shape([new THREE.Vector2(-2, -2), new THREE.Vector2(2, -2), new THREE.Vector2(2, 2), new THREE.Vector2(-2, 2)]);
    shape.holes.push(new THREE.Path().absarc(0, 0, 1, 0, Math.PI * 2, false));
    const surround = new THREE.Mesh(new THREE.ShapeGeometry(shape, 48), new THREE.MeshBasicMaterial({ colorWrite: false }));
    surround.position.z = -0.001;
    const backdrop = new THREE.Mesh(backdropGeometry(), new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }));
    backdrop.position.z = -0.999;
    this.clip.add(surround, backdrop);
    const square = new THREE.Mesh(squareBackdropGeometry(), backdrop.material);
    square.position.z = -0.999;
    this.fill.add(square);
  }

  /** `lightShot` is called with each shot's framing just before its body is drawn. */
  draw(renderer: PortraitRenderer, scene: THREE.Scene, shots: readonly PortraitShot[], lightShot: (framing: PortraitFraming) => void): void {
    if (shots.length === 0) return;
    const saved = {
      autoClear: renderer.autoClear,
      shadows: renderer.shadowMap.autoUpdate,
      background: scene.background,
      matrices: scene.matrixWorldAutoUpdate,
    };
    renderer.autoClear = false;
    renderer.shadowMap.autoUpdate = false;
    scene.background = null;
    scene.matrixWorldAutoUpdate = false;
    const ratio = renderer.getPixelRatio();
    renderer.setScissorTest(true);
    for (const { slot, viewport, scissor, framing } of shots) {
      const { x, y, width, height } = viewport;
      renderer.setViewport(x / ratio, y / ratio, width / ratio, height / ratio);
      renderer.setScissor(scissor.x / ratio, scissor.y / ratio, scissor.width / ratio, scissor.height / ratio);
      // The world's last draw may have left depth writes off, which a clear obeys.
      renderer.state.buffers.depth.setMask(true);
      renderer.clearDepth();
      renderer.render(slot === 'body' ? this.fill : this.clip, this.clipCamera);
      if (framing === undefined) continue;
      const camera = this.cameras[slot];
      aim(camera, framing, width / height);
      lightShot(framing);
      renderer.render(scene, camera);
    }
    renderer.setScissorTest(false);
    renderer.getSize(this.size);
    renderer.setViewport(0, 0, this.size.x, this.size.y);
    renderer.setScissor(0, 0, this.size.x, this.size.y);
    renderer.autoClear = saved.autoClear;
    renderer.shadowMap.autoUpdate = saved.shadows;
    scene.background = saved.background;
    scene.matrixWorldAutoUpdate = saved.matrices;
  }
}

function portraitCamera(layer: number): THREE.OrthographicCamera {
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, PORTRAIT.distance * 2);
  camera.layers.set(layer);
  return camera;
}

function aim(camera: THREE.OrthographicCamera, framing: PortraitFraming, aspect: number): void {
  const { eye, focus, halfHeight } = framing;
  applyFrustum(camera, halfHeight, aspect);
  camera.position.set(eye.x, eye.y, eye.z);
  camera.lookAt(focus.x, focus.y, focus.z);
  camera.updateMatrixWorld();
}

/** The backdrop's color at a point of the clip camera's square: light a little above the middle, dark at the rim `reach` away. */
function backdropColor(x: number, y: number, reach: number): THREE.Color {
  const share = clamp(Math.hypot(x, y - 0.3) / reach, 0, 1);
  return new THREE.Color(PORTRAIT.backdropCenter).lerp(new THREE.Color(PORTRAIT.backdropRim), share);
}

/** The whole square, shaded as the disc is, its rim at the square's corners. */
function squareBackdropGeometry(): THREE.BufferGeometry {
  const geometry = new THREE.PlaneGeometry(2.1, 2.1, 16, 16);
  const position = geometry.getAttribute('position');
  const colors = new Float32Array(position.count * 3);
  for (let index = 0; index < position.count; index += 1) backdropColor(position.getX(index), position.getY(index), 1.6).toArray(colors, index * 3);
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geometry;
}

/** A disc a little wider than the circle, lit from a little above its middle. */
function backdropGeometry(): THREE.BufferGeometry {
  const geometry = new THREE.CircleGeometry(1.05, 48);
  const position = geometry.getAttribute('position');
  position.setY(0, 0.3);
  const center = new THREE.Color(PORTRAIT.backdropCenter);
  const rim = new THREE.Color(PORTRAIT.backdropRim);
  const colors = new Float32Array(position.count * 3);
  for (let index = 0; index < position.count; index += 1) (index === 0 ? center : rim).toArray(colors, index * 3);
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geometry;
}
