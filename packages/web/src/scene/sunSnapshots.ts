import * as THREE from 'three';
import { WORLD_TIME_RATE } from '@somnio/core';
import { SUN_SHADOW } from './dayNightSun';
import { RestoredContext } from './restoredContext';

// The shadow layers, beside the portraits' 1 to 3, 11, 12, and 15 (`PORTRAIT_LAYERS`). Every
// mesh of the world keeps layer 0, so the world's camera still draws it, and these layers say which
// shadow passes draw it too. Only the merge casters and the capture light leave layer 0, since no
// camera of the world may draw them.

/** The moving casters, drawn into both suns' maps every frame. */
export const MOVING_SHADOW_LAYER = 5;
/**
 * The static casters, split in four parts so a snapshot can be captured over four frames, none
 * drawing more than about a quarter of them.
 */
export const STATIC_SHADOW_LAYERS = [4, 9, 13, 14] as const;
/** Each sun's merge caster, which only that sun's shadow camera draws. */
export const MERGE_LAYERS = [6, 7] as const;
/** The capture light, which only the capture camera sees, so no other render collects it. */
export const CAPTURE_LAYER = 8;
/** The merge caster that brings a capture's parts so far into its next. */
export const CAPTURE_MERGE_LAYER = 10;

/**
 * Enrolls a subtree in shadow casting, on one of the sun's static layers for what is captured in its
 * snapshots or its moving layer for what is drawn into its maps every frame.
 *
 * Called per added subtree rather than once over the scene, because models resolve asynchronously. A
 * single sweep would miss every model still to come, and those are exactly the props whose missing
 * shadows read as floating.
 *
 * What pours (`modelWater.ts`) casts none. Light goes through it, a snapshot would hold its shadow still,
 * and three compiles a depth program of its own for a caster with `alphaToCoverage`.
 */
export function enableShadows(root: THREE.Object3D, layer: number): void {
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    object.castShadow = ![mesh.material].flat().some((material) => material.alphaToCoverage);
    object.receiveShadow = true;
    object.layers.enable(layer);
  });
}

/** One snapshot of the static casters: the direction the sun cast from as it was taken, the box's center, and the static content as it stood. */
export interface SnapshotKey {
  direction: THREE.Vector3;
  center: THREE.Vector3;
  version: number;
}

/** The world times of the two snapshots either side of `worldSeconds`, and how far it lies from the first toward the second. */
export function snapshotTimes(worldSeconds: number): { earlier: number; later: number; fade: number } {
  const index = Math.floor(worldSeconds / SUN_SHADOW.snapshotSeconds);
  const earlier = index * SUN_SHADOW.snapshotSeconds;
  return { earlier, later: earlier + SUN_SHADOW.snapshotSeconds, fade: (worldSeconds - earlier) / SUN_SHADOW.snapshotSeconds };
}

/** The box's center for a focus: the focus to the nearest whole step on every axis. */
export function snapshotCenter(focus: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  const step = SUN_SHADOW.recenterStep;
  return out.set(Math.round(focus.x / step) * step, Math.round(focus.y / step) * step, Math.round(focus.z / step) * step);
}

/** Whether a snapshot was taken from where another is wanted, whatever the static casters held. */
function sameView(a: SnapshotKey | undefined, b: SnapshotKey): boolean {
  return a !== undefined && a.direction.equals(b.direction) && a.center.equals(b.center);
}

function sameSnapshot(a: SnapshotKey | undefined, b: SnapshotKey): boolean {
  return sameView(a, b) && a!.version === b.version;
}

/**
 * What to do this frame to bring the held snapshots to the wanted ones. The two swap when the later one
 * held was taken from where the earlier one is wanted and the earlier one held was not, as at each
 * snapshot's tick. Then the one that differs is captured. When both differ, the one whose static casters
 * are older goes first, so while they change every frame, as while a sector builds, the two take turns.
 */
export function nextCapture(
  held: readonly [SnapshotKey | undefined, SnapshotKey | undefined],
  wanted: readonly [SnapshotKey, SnapshotKey],
): { swap: boolean; capture: 0 | 1 | undefined } {
  const swap = !sameView(held[0], wanted[0]) && sameView(held[1], wanted[0]);
  const [first, second] = swap ? [held[1], held[0]] : held;
  const stale = [!sameSnapshot(first, wanted[0]), !sameSnapshot(second, wanted[1])];
  if (stale[0] && stale[1]) return { swap, capture: (second?.version ?? -1) < (first?.version ?? -1) ? 1 : 0 };
  if (stale[0]) return { swap, capture: 0 };
  if (stale[1]) return { swap, capture: 1 };
  return { swap, capture: undefined };
}

/**
 * Whether the world clock outruns the snapshots, so the sun follows it (`SunSnapshots.follow`). A clock
 * running faster than twice the world's own pace does, as the splash's time-lapse does however its
 * frames are paced. So does one gap of a whole snapshot's span, as a long hide, since every snapshot is
 * then stale. `worldStep` is how far the clock moved between two frames and `realSeconds` how long
 * passed between them, so a pause, which the clock runs through at the world's pace, is no fast clock.
 */
export function outrunsSnapshots(worldStep: number, realSeconds: number): boolean {
  return worldStep >= SUN_SHADOW.snapshotSeconds || worldStep > 2 * WORLD_TIME_RATE * realSeconds;
}

/** A shadow map's target: a 16-bit depth texture behind a one-byte color attachment it never reads. */
function shadowTarget(compared: boolean): THREE.WebGLRenderTarget {
  const target = new THREE.WebGLRenderTarget(SUN_SHADOW.mapSize, SUN_SHADOW.mapSize, { format: THREE.RedFormat });
  const depth = new THREE.DepthTexture(SUN_SHADOW.mapSize, SUN_SHADOW.mapSize, THREE.UnsignedShortType);
  depth.format = THREE.DepthFormat;
  // A sun's map is compared in hardware, as three's own PCF map is. A snapshot is read as plain depth by its merge caster.
  depth.compareFunction = compared ? THREE.LessEqualCompare : null;
  depth.minFilter = depth.magFilter = compared ? THREE.LinearFilter : THREE.NearestFilter;
  target.depthTexture = depth;
  return target;
}

/**
 * A sun's shadow, cast from `castFrom` in the world rather than from where its light stands, so a low sun
 * lights the scene from where it stands while its shadows fall from no lower than the floor (`sunState`'s
 * `shadowDirection`). three stands a shadow camera where the light it is given stands, so it is given a
 * stand-in standing at `castFrom` that shares the real light's target.
 */
class CastShadow extends THREE.LightShadow<THREE.OrthographicCamera> {
  readonly isDirectionalLightShadow = true;
  readonly castFrom = new THREE.Vector3(0, 1, 0);
  private readonly standIn = new THREE.DirectionalLight();

  constructor() {
    const scale = SUN_SHADOW.orthographicScale;
    super(new THREE.OrthographicCamera(-scale, scale, scale, -scale, SUN_SHADOW.near, SUN_SHADOW.far));
    this.mapSize.set(SUN_SHADOW.mapSize, SUN_SHADOW.mapSize);
    this.normalBias = SUN_SHADOW.normalBias;
  }

  override updateMatrices(light: THREE.DirectionalLight): void {
    this.standIn.target = light.target;
    this.standIn.position.copy(this.castFrom);
    this.standIn.updateMatrixWorld();
    super.updateMatrices(this.standIn);
  }
}

/** A sun light, dark until lit, whose shadow is cast from a point of its own (`CastShadow`). */
class SunLight extends THREE.DirectionalLight {
  declare shadow: CastShadow;

  constructor() {
    super(0xffffff, 0);
    this.shadow = new CastShadow();
    this.castShadow = true;
  }
}

/**
 * A caster over the whole map that writes a snapshot's depth into it, so the bodies drawn each frame
 * and the static casters, captured only now and then, meet in one map and filter as one. It is on its
 * own layer, off layer 0, so only the shadow pass meant to draw it does.
 */
function mergeCaster(layer: number): { mesh: THREE.Mesh; snapshot: THREE.IUniform<THREE.Texture | null> } {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const snapshot: THREE.IUniform<THREE.Texture | null> = { value: null };
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  mesh.customDepthMaterial = new THREE.ShaderMaterial({
    uniforms: { snapshot },
    vertexShader: 'varying vec2 vUv;\nvoid main() {\n\tvUv = position.xy * 0.5 + 0.5;\n\tgl_Position = vec4( position.xy, 0.0, 1.0 );\n}',
    // The color no shadow reads is written all the same: on ANGLE's Metal backend a fragment shader
    // that writes no color writes no depth either.
    fragmentShader:
      'uniform sampler2D snapshot;\nvarying vec2 vUv;\nvoid main() {\n\tgl_FragDepth = texture2D( snapshot, vUv ).r;\n\tgl_FragColor = vec4( 1.0 );\n}',
  });
  mesh.castShadow = true;
  mesh.frustumCulled = false;
  mesh.layers.set(layer);
  mesh.visible = false;
  return { mesh, snapshot };
}

/**
 * The sun as two lights fading from one snapshot of the static casters to the next, 4 real seconds
 * apart, with the moving bodies drawn into both every frame.
 *
 * A map drawn every frame from a sun that turns slides every receiver across its texels, so each
 * shadow edge flips pixels back and forth as it moves. Here the static casters are captured only
 * at fixed directions, and each pixel changes one way between two of them as the light fades.
 *
 * Only the shadows come from the snapshots' directions. Both suns light the scene from where the sun
 * stands (`shine`), which for a low sun lies below the floor its shadows are cast from.
 */
export class SunSnapshots {
  /** The earlier snapshot's sun, then the later one's. */
  readonly suns: readonly [SunLight, SunLight] = [new SunLight(), new SunLight()];
  /** The way each sun's shadows fall, as `shadowFalls` last read them. */
  private readonly falls = [new THREE.Vector3(), new THREE.Vector3()];
  /** Where the sun stands, which the suns light the scene from. */
  private readonly shading = new THREE.Vector3(0, 1, 0);
  /** The held snapshots, each the static casters' depth from its sun. */
  private snapshots: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget] = [shadowTarget(false), shadowTarget(false)];
  private held: [SnapshotKey | undefined, SnapshotKey | undefined] = [undefined, undefined];
  private wanted: [SnapshotKey, SnapshotKey] = [
    { direction: new THREE.Vector3(0, 1, 0), center: new THREE.Vector3(), version: 0 },
    { direction: new THREE.Vector3(0, 1, 0), center: new THREE.Vector3(), version: 0 },
  ];
  /** Counts each change to the static casters, which no snapshot taken before it holds. */
  private version = 0;
  /** Whether the next capture takes every snapshot that differs, as at a reveal, rather than a part of one. */
  private atOnce = false;
  /** Whether the first sun follows the clock alone, captured whole each frame its snapshot is stale, as while the clock outruns the snapshots (`follow`). */
  private following = false;
  /** The sun's whole light, which the two suns share, and how far it has faded from the first to the second. */
  private intensity = 0;
  private fade = 0;
  private readonly merges = MERGE_LAYERS.map(mergeCaster);
  /** A capture under way: the snapshot it is for, what it was taken as, and how many of the static casters' parts it holds. */
  private pending: { target: THREE.WebGLRenderTarget; key: SnapshotKey; parts: number } | undefined;
  /** The parts captured so far, in one of the two while the next is drawn into the other. */
  private readonly partial = [shadowTarget(false), shadowTarget(false)] as const;
  private readonly partialMerge = mergeCaster(CAPTURE_MERGE_LAYER);
  private readonly captureLight = new SunLight();
  private readonly captureCamera = new THREE.OrthographicCamera();
  private readonly captureTarget = new THREE.WebGLRenderTarget(1, 1);
  /**
   * A restored context has lost every snapshot's depth, so each one due is captured again whole before
   * the next frame shows it. It has lost each sun's map too, so each is drawn again, a dark one's as well.
   */
  private readonly restored = new RestoredContext(() => {
    for (const sun of this.suns) sun.shadow.needsUpdate = true;
    this.held = [undefined, undefined];
    this.markDirty(true);
  });
  /** Holds the merge casters and the capture light, which only the shadow passes see. */
  private readonly helpers = new THREE.Group();
  /** Scratch for `aim`. */
  private readonly basis = new THREE.Matrix4();
  private readonly orientation = new THREE.Quaternion();
  private readonly inverse = new THREE.Quaternion();

  constructor() {
    this.suns.forEach((sun, index) => {
      sun.shadow.map = shadowTarget(true);
      sun.shadow.needsUpdate = true;
      sun.shadow.camera.layers.set(MOVING_SHADOW_LAYER);
      sun.shadow.camera.layers.enable(MERGE_LAYERS[index]!);
    });
    this.captureLight.layers.set(CAPTURE_LAYER);
    this.captureCamera.layers.set(CAPTURE_LAYER);
    this.partialMerge.mesh.visible = true;
    this.helpers.name = 'somnio-sun-snapshots';
    this.helpers.add(...this.merges.map((merge) => merge.mesh), this.partialMerge.mesh, this.captureLight, this.captureLight.target);
  }

  /** What the scene holds for the snapshots: the suns and their targets, and the group of the merge casters and the capture light. */
  objects(): THREE.Object3D[] {
    return [...this.suns.flatMap((sun) => [sun, sun.target]), this.helpers];
  }

  /** Lights the scene from `direction`, where the sun stands, and has the suns' shadows fall `shadowStrength` dark. */
  shine(direction: THREE.Vector3Like, shadowStrength: number): void {
    this.shading.copy(direction);
    for (const sun of this.suns) sun.shadow.intensity = shadowStrength;
    this.aimSuns();
  }

  /**
   * Asks for the snapshots cast from `earlier` and `later`, round the box centered on `center`, and
   * shares the light between the suns `fade` of the way from the first to the second.
   */
  want(earlier: THREE.Vector3, later: THREE.Vector3, center: THREE.Vector3, fade: number, intensity: number, color: THREE.Color): void {
    this.following = false;
    const [first, second] = this.wanted;
    first.direction.copy(earlier);
    second.direction.copy(later);
    first.center.copy(center);
    second.center.copy(center);
    first.version = second.version = this.version;
    this.intensity = intensity;
    this.fade = fade;
    for (const sun of this.suns) sun.color.copy(color);
    this.aimSuns();
  }

  /**
   * Lights the first sun alone, its snapshot cast from `direction`, for a clock that outruns the snapshots (`outrunsSnapshots`).
   * No snapshot could be captured in parts before the next is due, and a sun sweeping that fast shows no
   * flicker, so its snapshot is captured whole each frame it is stale. A second snapshot no longer as
   * wanted, taken from elsewhere or before the static casters changed, is let go, so the second sun stays
   * dark until it is captured again. One still as wanted, as at night or in a room, is kept.
   */
  follow(direction: THREE.Vector3, center: THREE.Vector3, intensity: number, color: THREE.Color): void {
    this.want(direction, direction, center, 0, intensity, color);
    this.following = true;
    if (this.held[1] === undefined || sameSnapshot(this.held[1], this.wanted[1])) return;
    this.held[1] = undefined;
    this.aimSuns();
  }

  /**
   * The static casters changed, so no snapshot held shows them. `atOnce` captures both on the next
   * frame, for a change no snapshot may outlive by a frame, such as a new space revealed. Answers the
   * number `capturedSince` knows the change by.
   */
  markDirty(atOnce = false): number {
    this.version += 1;
    for (const key of this.wanted) key.version = this.version;
    this.atOnce ||= atOnce;
    return this.version;
  }

  /** Whether every snapshot the suns show was taken after the change `markDirty` numbered so. */
  capturedSince(change: number): boolean {
    return this.held.every((key) => key === undefined || key.version >= change);
  }

  /**
   * Captures a quarter of the snapshot the suns most need, if any. The first parts of the static casters
   * go into maps of their own, a part a frame, each with those before it merged in. The last goes
   * straight into the snapshot, so a sun never shows a snapshot part taken. While following the clock, or
   * after a change no snapshot may outlive (`markDirty`), it captures whole instead what is due. It answers
   * whether it captured anything.
   */
  capture(renderer: THREE.WebGLRenderer, scene: THREE.Scene): boolean {
    this.restored.watch(renderer.domElement);
    let captured = false;
    if (this.following) {
      captured = !sameSnapshot(this.held[0], this.wanted[0]);
      if (captured) this.captureWhole(renderer, scene, 0);
    } else {
      const whole = this.atOnce;
      for (;;) {
        const { swap, capture } = nextCapture(this.held, this.wanted);
        if (swap) {
          this.held = [this.held[1], this.held[0]];
          this.snapshots = [this.snapshots[1], this.snapshots[0]];
        }
        if (capture === undefined) {
          this.pending = undefined;
          break;
        }
        captured = true;
        if (!whole) {
          this.capturePart(renderer, scene, capture);
          break;
        }
        this.captureWhole(renderer, scene, capture);
      }
    }
    this.atOnce = false;
    this.aimSuns();
    return captured;
  }

  /** The way each sun's shadows fall, from where it casts them toward its target, as last aimed. */
  shadowFalls(): readonly THREE.Vector3[] {
    this.suns.forEach((sun, index) => this.falls[index]!.copy(sun.target.position).sub(sun.shadow.castFrom).normalize());
    return this.falls;
  }

  /**
   * Captures the next part of the snapshot at `index`. One under way still finishes after the static
   * casters changed, as they do each frame while a sector builds. The snapshot then keeps the version the
   * capture began with, so it is captured again afterwards rather than never finished.
   */
  private capturePart(renderer: THREE.WebGLRenderer, scene: THREE.Scene, index: 0 | 1): void {
    const target = this.snapshots[index];
    const wanted = this.wanted[index];
    if (this.pending?.target !== target || !sameView(this.pending.key, wanted)) this.pending = { target, key: copyKey(wanted), parts: 0 };
    const { key, parts } = this.pending;
    const last = parts === STATIC_SHADOW_LAYERS.length - 1;
    const layers: number[] = [STATIC_SHADOW_LAYERS[parts]!];
    if (parts > 0) {
      this.partialMerge.snapshot.value = this.partial[(parts - 1) % 2]!.depthTexture;
      layers.push(CAPTURE_MERGE_LAYER);
    }
    this.render(renderer, scene, key, last ? target : this.partial[parts % 2]!, ...layers);
    this.pending.parts += 1;
    if (!last) return;
    this.held[index] = key;
    this.pending = undefined;
  }

  /** Captures a snapshot whole on this frame, every part of the static casters in one pass, and drops any capture under way. */
  private captureWhole(renderer: THREE.WebGLRenderer, scene: THREE.Scene, index: 0 | 1): void {
    const key = copyKey(this.wanted[index]);
    this.render(renderer, scene, key, this.snapshots[index], ...STATIC_SHADOW_LAYERS);
    this.held[index] = key;
    this.pending = undefined;
  }

  /** Renders only the capture light's shadow pass of `layers` into `map`. The capture camera sees nothing but that light, so the render draws no mesh and collects no other light. */
  private render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, key: SnapshotKey, map: THREE.WebGLRenderTarget, ...layers: number[]): void {
    this.aim(this.captureLight, key);
    this.captureLight.shadow.map = map;
    this.captureLight.shadow.camera.layers.disableAll();
    for (const layer of layers) this.captureLight.shadow.camera.layers.enable(layer);
    const target = renderer.getRenderTarget();
    const face = renderer.getActiveCubeFace();
    const level = renderer.getActiveMipmapLevel();
    renderer.setRenderTarget(this.captureTarget);
    renderer.render(scene, this.captureCamera);
    renderer.setRenderTarget(target, face, level);
  }

  /**
   * Casts each sun's shadow from its held snapshot's direction at its center, so its map and its matrix
   * stay the snapshot's. Each sun lights the scene from `shading`, and the two share the light by the
   * fade. While one sun's snapshot ranks above the other's (`standing`), it carries the whole light. The
   * box's center is no part of that rank, since a snapshot taken round another center shows the same
   * shadows wherever the view reaches. While both are wanted from one direction, as at night and in a
   * room, the two suns would light alike, so the first carries the whole light. A sun left dark draws
   * no shadow map, which saves a frame its moving casters and its merge caster, once its map has been
   * drawn: three binds a sun's map to the lit materials' shadow sampler, dark or not, and a map never
   * drawn has no texture behind it, so each sun's is drawn once as it is made and once after a restored
   * context (`needsUpdate`).
   */
  private aimSuns(): void {
    const first = this.standing(0);
    const second = this.standing(1);
    let share = this.fade;
    if (second > first) share = 1;
    else if (first > second || this.wanted[0].direction.equals(this.wanted[1].direction)) share = 0;
    this.suns[0].intensity = this.intensity * (1 - share);
    this.suns[1].intensity = this.intensity * share;
    for (const sun of this.suns) sun.shadow.autoUpdate = sun.intensity > 0;
    for (const index of [0, 1] as const) {
      const key = this.held[index];
      const merge = this.merges[index]!;
      merge.mesh.visible = key !== undefined;
      merge.snapshot.value = this.snapshots[index].depthTexture;
      const sun = this.suns[index];
      this.aim(sun, key ?? this.wanted[index]);
      sun.position.copy(sun.target.position).addScaledVector(this.shading, SUN_SHADOW.distance);
      sun.updateMatrixWorld();
    }
  }

  /** How a sun's snapshot stands for lighting: 2 taken from the direction it is wanted from, 1 from another, as after a long hide moved the clock on, 0 none held. */
  private standing(index: 0 | 1): number {
    const key = this.held[index];
    if (key === undefined) return 0;
    return key.direction.equals(this.wanted[index].direction) ? 2 : 1;
  }

  /**
   * Carries a light's shadow volume to a snapshot's center, quantized to whole texels in the plane square
   * to the direction it is cast from. That is where the map's grid lives, so any other rounding leaves a
   * fractional phase that re-samples the same silhouette differently each time.
   */
  private aim(light: SunLight, key: SnapshotKey): void {
    const texel = (2 * SUN_SHADOW.orthographicScale) / SUN_SHADOW.mapSize;
    // `Matrix4.lookAt` only uses `eye - target` normalized, so the direction against the origin yields
    // the basis the shadow camera's own `lookAt` builds from where it stands.
    this.basis.lookAt(key.direction, ORIGIN, light.up);
    this.orientation.setFromRotationMatrix(this.basis);
    const anchor = light.target.position.copy(key.center).applyQuaternion(this.inverse.copy(this.orientation).invert());
    // Only the two axes spanning the map; depth needs no snapping.
    anchor.x = Math.round(anchor.x / texel) * texel;
    anchor.y = Math.round(anchor.y / texel) * texel;
    anchor.applyQuaternion(this.orientation);
    light.target.updateMatrixWorld();
    light.shadow.castFrom.copy(anchor).addScaledVector(key.direction, SUN_SHADOW.distance);
  }
}

function copyKey(key: SnapshotKey): SnapshotKey {
  return { direction: key.direction.clone(), center: key.center.clone(), version: key.version };
}

const ORIGIN = new THREE.Vector3();
