/**
 * The marks a laughing or crying dreamer gives off: three "ha"s rising beside the head on each loop
 * of `Laugh`, and four tears falling from beside the eyes on each loop of `Cry`, each on the clip's
 * own beat. Each mark is placed every frame from the head bone and the time of the body's own clip,
 * so the marks follow the clip through a hit-pause. A "ha" stands off the head to the body's own side
 * and before its face, and draws over everything. A tear starts at its place on the head and arcs out
 * along the body's own side, up and then down. Both turn with the way the body faces.
 *
 * The marks come from a pool per kind, sized for four dreamers at once, and a dreamer past it draws
 * none. Every frame gives them out again, so a mark goes the frame its pose ends or its body leaves.
 * They hang on a root of their own on the scene, never in a model holder, so no portrait shows them.
 * None shows under reduced motion or in a stalled tab, and a body's marks come back after a stall
 * with the clip's next loop, so none reappears part-way through its beat. Their two kinds compile
 * in the scene's prewarm, and none adds a light.
 */
import * as THREE from 'three';
import type { Pose, Posture } from '@somnio/protocol';
import { gameFont } from '@/ui/fonts';
import { POSE_CLIPS } from './animation';
import { CHARACTER_SCALE } from './placement';

export const EXPRESSION_MARK_NAMES = { laughing: 'somnio-laugh-mark', crying: 'somnio-tear' } as const;

type Expression = keyof typeof EXPRESSION_MARK_NAMES & Pose;

/** How many laughing dreamers, and as many crying ones, draw their marks at once, which sizes each kind's pool. */
export const EXPRESSION_MARK_DREAMERS = 4;

/** What a mark reads of a body: its posture, the action rising on its own layer, its head bone, and the way it is drawn facing. */
export interface ExpressionBody {
  readonly posture: Posture | undefined;
  readonly action: THREE.AnimationAction | undefined;
  readonly headBone: THREE.Object3D | undefined;
  readonly currentYaw: number;
}

/**
 * How each kind's marks are timed and sized. Each mark has its beat, a share of the clip, and its
 * lead, in seconds: it appears `beat × duration − lead` into the clip and lasts `life` seconds. It
 * is `size` meters across, and never fewer than `minPixels` on screen. The sizes, and the distances
 * a mark stands off the head and drifts by, are the asset pack's review page's, which draws a body
 * at its people's scale alone, so each is scaled by `CHARACTER_SCALE` as the body is.
 */
const EXPRESSIONS: Readonly<Record<Expression, { marks: readonly { beat: number; lead: number }[]; life: number; size: number; minPixels: number }>> = {
  laughing: {
    marks: [
      { beat: 0.21, lead: 0.12 },
      { beat: 0.39, lead: 0.12 },
      { beat: 0.57, lead: 0.12 },
    ],
    life: 0.79,
    size: 0.12 * CHARACTER_SCALE,
    minPixels: 15,
  },
  crying: {
    marks: [
      { beat: 0.25, lead: 0.09 },
      { beat: 0.25, lead: -0.09 },
      { beat: 0.42, lead: 0.09 },
      { beat: 0.42, lead: -0.09 },
    ],
    life: 0.63,
    size: 0.064 * CHARACTER_SCALE,
    minPixels: 8,
  },
};

/** The share of its life a mark takes to grow to its whole size. */
const GROW_SHARE = 1 / 7;

const MARK_CANVAS_PIXELS = 128;

const UP = new THREE.Vector3(0, 1, 0);

/** What a body's marks wait on for the next loop of its clip: the action, and its time as last drawn. */
interface Hush {
  action: THREE.AnimationAction;
  time: number;
}

export class ExpressionMarks {
  readonly root = new THREE.Group();
  /** The turn that takes a direction in the world into the overlay's own axes, x across the screen and y up it. */
  private readonly toScreen: THREE.Quaternion;
  private readonly reducedMotion: boolean;
  /** Has a mark draw over the see-through spots (`FadeOccluders.hang`). */
  private readonly hang: (object: THREE.Object3D) => void;
  /** Drawn on first need, so a scene that never shows or compiles a mark rasterizes nothing. */
  private drawn: Record<Expression, THREE.CanvasTexture> | undefined;
  private readonly pools: Record<Expression, THREE.Sprite[]> = { laughing: [], crying: [] };
  /** The bodies whose marks wait for their clip's next loop after a stall, by entity id. */
  private hushed = new Map<string, Hush>();
  private readonly head = new THREE.Vector3();
  private readonly offset = new THREE.Vector3();
  private readonly onScreen = new THREE.Vector3();

  /** `orientation` is the overlay's, the fixed turn of the camera the marks face. */
  constructor(orientation: THREE.Quaternion, reducedMotion: boolean, hang: (object: THREE.Object3D) => void) {
    this.hang = hang;
    this.toScreen = orientation.clone().invert();
    this.reducedMotion = reducedMotion;
  }

  /**
   * Gives the marks out again to the bodies laughing or crying in their own clip, in the order given,
   * each at least `metersPerPixel × minPixels` across. While `stalled`, none shows, and the bodies
   * laughing or crying show none until their clip's next loop.
   */
  tick(bodies: ReadonlyMap<string, ExpressionBody>, stalled: boolean, metersPerPixel: number): void {
    for (const pool of Object.values(this.pools)) for (const sprite of pool) sprite.visible = false;
    if (this.reducedMotion) return;
    const given: Record<Expression, number> = { laughing: 0, crying: 0 };
    const hushed = new Map<string, Hush>();
    for (const [entityId, body] of bodies) {
      const pose = body.posture?.pose;
      const { action, headBone } = body;
      if ((pose !== 'laughing' && pose !== 'crying') || action === undefined || headBone === undefined || action.getClip().name !== POSE_CLIPS[pose].idle)
        continue;
      const hush = this.hushed.get(entityId);
      if (stalled || (hush?.action === action && hush.time <= action.time)) {
        hushed.set(entityId, { action, time: action.time });
        continue;
      }
      const { marks, life, size: least, minPixels } = EXPRESSIONS[pose];
      if (given[pose] + marks.length > marks.length * EXPRESSION_MARK_DREAMERS) continue;
      const first = given[pose];
      given[pose] += marks.length;
      const duration = action.getClip().duration;
      const size = Math.max(least, metersPerPixel * minPixels);
      // The mixer sets only local transforms, so the bone's world matrix is stale until asked for.
      headBone.updateWorldMatrix(true, false);
      headBone.getWorldPosition(this.head);
      marks.forEach(({ beat, lead }, index) => {
        const t = (action.time - beat * duration + lead) / life;
        if (t < 0 || t >= 1) return;
        const sprite = this.sprite(pose, first + index);
        const side = index % 2 === 0 ? 1 : -1;
        const extent = size * Math.min(1, t / GROW_SHARE);
        sprite.scale.set(extent, extent, 1);
        sprite.material.opacity = Math.min(1, (1 - t) * 3);
        if (pose === 'laughing') this.placeLaugh(sprite, side, t, size, body.currentYaw);
        else this.placeTear(sprite, side, t, size, headBone, body.currentYaw);
        sprite.visible = true;
      });
    }
    this.hushed = hushed;
  }

  /** Compiles the marks' program, so the first laugh or cry compiles nothing. */
  async compile(renderer: Pick<THREE.WebGLRenderer, 'compileAsync'>, camera: THREE.Camera, scene: THREE.Scene): Promise<void> {
    this.sprite('laughing', 0);
    this.sprite('crying', 0);
    await renderer.compileAsync(this.root, camera, scene);
  }

  /** A "ha" off the body's own side of the head and before its face, rising and tipping outward as it goes. */
  private placeLaugh(sprite: THREE.Sprite, side: number, t: number, size: number, yaw: number): void {
    const across = size / CHARACTER_SCALE;
    sprite.position
      .set(side * (0.21 + 0.48 * across + 0.08 * t), 0.12 + 0.22 * t + (across - 0.12) * 0.7, 0.32)
      .multiplyScalar(CHARACTER_SCALE)
      .applyAxisAngle(UP, yaw)
      .add(this.head);
    // Tipped outward by as much as the body's side shows across the screen, so a mark seen in profile stands upright.
    const outward = this.onScreen.set(side, 0, 0).applyAxisAngle(UP, yaw).applyQuaternion(this.toScreen).x;
    sprite.material.rotation = -outward * (0.19 + 0.18 * t);
  }

  /**
   * A tear from beside an eye, set on the head bone, then arcing out along the body's own side, up and
   * then down, turned by the way the body faces. Its round end leads along the arc it flies, so its point
   * trails back along the way it came, on screen, whichever way the body faces the camera.
   */
  private placeTear(sprite: THREE.Sprite, side: number, t: number, size: number, headBone: THREE.Object3D, yaw: number): void {
    const sideways = 0.33 + size / CHARACTER_SCALE;
    const drift = this.offset
      .set(side * t * sideways, t * (0.24 - 0.49 * t), 0.09 * t)
      .multiplyScalar(CHARACTER_SCALE)
      .applyAxisAngle(UP, yaw);
    headBone.localToWorld(sprite.position.set(side * 0.21, 0.22, 0.51)).add(drift);
    // The drift's rate of change along `t`, taken onto the screen. The texture's point is up, and a
    // sprite's rotation turns it counterclockwise on screen, so the point is turned to face back along it.
    const flight = this.onScreen
      .set(side * sideways, 0.24 - 0.98 * t, 0.09)
      .applyAxisAngle(UP, yaw)
      .applyQuaternion(this.toScreen);
    sprite.material.rotation = Math.atan2(flight.x, -flight.y);
  }

  /** The pool's sprite at `index` of a kind, made on first need. */
  private sprite(kind: Expression, index: number): THREE.Sprite {
    const pool = this.pools[kind];
    while (pool.length <= index) {
      const sprite = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: this.textures[kind], depthTest: kind === 'crying', depthWrite: false, transparent: true, toneMapped: false }),
      );
      sprite.name = EXPRESSION_MARK_NAMES[kind];
      this.hang(sprite);
      sprite.visible = false;
      sprite.frustumCulled = false;
      this.root.add(sprite);
      pool.push(sprite);
    }
    return pool[index]!;
  }

  private get textures(): Record<Expression, THREE.CanvasTexture> {
    this.drawn ??= { laughing: markTexture(paintLaugh), crying: markTexture(paintTear) };
    return this.drawn;
  }
}

/** A square canvas `paint` draws a mark on, as a texture; left blank where the canvas has no 2D context. */
function markTexture(paint: (context: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = MARK_CANVAS_PIXELS;
  canvas.height = MARK_CANVAS_PIXELS;
  const context = canvas.getContext('2d');
  if (context !== null) paint(context);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** "ha" in the title font, slanted, white in a black edge, centered and shrunk to fit the canvas with its edge. */
function paintLaugh(context: CanvasRenderingContext2D): void {
  const word = 'ha';
  context.font = `italic 700 110px ${gameFont('title').family}`;
  context.lineJoin = 'round';
  context.lineWidth = 12;
  context.strokeStyle = 'black';
  context.fillStyle = 'white';
  const { actualBoundingBoxLeft: left, actualBoundingBoxRight: right } = context.measureText(word);
  const scale = Math.min(1, (MARK_CANVAS_PIXELS - context.lineWidth - 8) / (left + right));
  context.translate(MARK_CANVAS_PIXELS / 2, 95);
  context.scale(scale, scale);
  const x = (left - right) / 2;
  context.strokeText(word, x, 0);
  context.fillText(word, x, 0);
}

/** A light-blue drop, pointed at the top, in a dark blue edge, with a white glint. */
function paintTear(context: CanvasRenderingContext2D): void {
  context.moveTo(64, 6);
  context.bezierCurveTo(58, 30, 21, 51, 21, 80);
  context.arc(64, 80, 43, Math.PI, 0, true);
  context.bezierCurveTo(107, 51, 70, 30, 64, 6);
  context.fillStyle = '#58d6ff';
  context.fill();
  context.lineWidth = 7;
  context.strokeStyle = '#13618f';
  context.stroke();
  context.beginPath();
  context.ellipse(49, 72, 10, 17, 0.4, 0, Math.PI * 2);
  context.fillStyle = 'white';
  context.fill();
}
