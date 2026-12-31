/**
 * The fireworks in the sky: a spark climbs from the ground where one is lit and breaks into three bursts, each
 * a ball of sparks trailing copies of themselves that slow, fall, and burn out. Each firework is one point
 * cloud drawn over the world, lit by no light and casting none, and every one draws with one material, compiled
 * in the scene's prewarm. Its buffers go as its last spark does. Under reduced motion a soft glow swells and
 * dims where the first burst would stand, and nothing moves.
 */
import * as THREE from 'three';
import { lightMaterial, whiteTexture } from './lightMaterials';

/** The name of the group every firework hangs on. */
export const FIREWORKS_NAME = 'somnio-fireworks';

/** The bursts of a firework: how many seconds after it is lit, where from the top of its climb, of how many sparks, and how fast these leave. */
const BURSTS = [
  { at: 0.8, from: new THREE.Vector3(0, 0, 0), sparks: 130, speed: 7.4 },
  { at: 1.3, from: new THREE.Vector3(-2.6, -0.9, 1.4), sparks: 80, speed: 4.8 },
  { at: 1.7, from: new THREE.Vector3(2.6, -0.3, -1.5), sparks: 80, speed: 4.8 },
] as const;
/** When each burst goes off, in seconds after a firework is lit, by which it is drawn and heard. */
export const FIREWORK_BURSTS_AT: readonly number[] = BURSTS.map(({ at }) => at);

/** How far over the ground it is lit, and how high over that it climbs. */
const LIT_HEIGHT = 0.2;
const CLIMB_METERS = 4.6;
/** The climbing spark: a tail of points, each a little later and dimmer than the one before. */
const CLIMB = { points: 26, apart: 0.016, speed: 5.8, seconds: 0.8, color: 0xffe2a0, brightness: 1.6, dimsOver: 30 };
/** A burst's sparks: how long each burns, how the air slows it and how it falls, and the points it trails. */
const SPARK = { seconds: 1.7, drag: 2.6, fall: 0.95, trail: 6, trailApart: 0.035, brightness: 1.05, trailDims: 0.16, unevenness: 0.14, paleEvery: 6 };
/** How fast a spark's light goes. */
const BURN_POWER = 1.3;
/** The angle between one spark and the next round a burst, which spreads them evenly over a ball. */
const GOLDEN_ANGLE = 2.39996;
/** The colors of a burst, most sparks' and every sixth's paler one. A firework's bursts take three in turn. */
const PALETTE = [
  { spark: 0xffd36b, pale: 0xfff3c4 },
  { spark: 0x8fd2ff, pale: 0xffffff },
  { spark: 0xff8fb0, pale: 0xffe0ea },
  { spark: 0xa6f08c, pale: 0xf4ffe2 },
] as const;
/** How wide a spark is drawn. */
const SPARK_METERS = 0.19;
/** Over the world and every name in it. */
const FIREWORK_ORDER = 20;

/** The glow in a firework's place under reduced motion: how wide it is, how bright at most, and from when to when it shows. */
const GLOW = { meters: 7, opacity: 0.5, from: FIREWORK_BURSTS_AT[0]!, seconds: 2.4 };

/** One point of the cloud: when it shows and for how long, from where it leaves and how fast, and its color. */
interface Spark {
  shows: number;
  burns: number;
  climbs: boolean;
  from: THREE.Vector3;
  velocity: THREE.Vector3;
  color: THREE.Color;
}

interface Firework {
  litAt: number;
  lasts: number;
  object: THREE.Object3D;
  pose: (elapsed: number) => void;
  dispose: () => void;
}

export class Fireworks {
  readonly root = new THREE.Group();
  private readonly orientation: THREE.Quaternion;
  private readonly reducedMotion: boolean;
  private readonly sparkMaterial = new THREE.PointsMaterial({
    sizeAttenuation: false,
    vertexColors: true,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    map: whiteTexture(32, 32, sparkAlpha),
  });
  private readonly glowMaterial = lightMaterial(
    whiteTexture(64, 64, (u, v) => (1 - Math.min(1, fromMiddle(u, v))) ** 2),
    0xffffff,
    0,
  );
  private readonly glowGeometry = new THREE.PlaneGeometry(GLOW.meters, GLOW.meters);
  private clock = 0;
  private burning: Firework[] = [];

  /** `orientation` turns a plane to face the camera, as the plaques are turned. */
  constructor(orientation: THREE.Quaternion, reducedMotion: boolean) {
    this.orientation = orientation;
    this.reducedMotion = reducedMotion;
    this.glowMaterial.depthTest = false;
    this.root.name = FIREWORKS_NAME;
  }

  /** Lights a firework at a point on the ground, its colors by `seed`. */
  light(ground: THREE.Vector3, seed: number): void {
    const firework = this.reducedMotion ? this.glow(ground, seed) : this.sparks(ground, seed);
    firework.object.renderOrder = FIREWORK_ORDER;
    firework.pose(0);
    this.burning.push(firework);
    this.root.add(firework.object);
  }

  /** Draws each firework as it stands `seconds` into the scene's clock, a spark as wide as `metersPerPixel` has it, and lets go of those burnt out, or of all in a `stalled` tab. */
  tick(seconds: number, stalled: boolean, metersPerPixel: number): void {
    this.clock = seconds;
    if (this.burning.length === 0) return;
    if (metersPerPixel > 0) this.sparkMaterial.size = SPARK_METERS / metersPerPixel;
    this.burning = this.burning.filter((firework) => {
      const elapsed = seconds - firework.litAt;
      if (stalled || elapsed >= firework.lasts) {
        letGo(firework);
        return false;
      }
      firework.pose(elapsed);
      return true;
    });
  }

  clear(): void {
    for (const firework of this.burning) letGo(firework);
    this.burning = [];
  }

  /** Compiles what a firework draws with, so the first one lit compiles nothing. */
  async compile(renderer: Pick<THREE.WebGLRenderer, 'compileAsync'>, camera: THREE.Camera, scene: THREE.Scene): Promise<void> {
    const drawn = this.reducedMotion ? new THREE.Mesh(this.glowGeometry, this.glowMaterial) : new THREE.Points(cloudGeometry(1), this.sparkMaterial);
    await renderer.compileAsync(drawn, camera, scene);
  }

  private sparks(ground: THREE.Vector3, seed: number): Firework {
    const sparks = sparksOf(ground, seed);
    const geometry = cloudGeometry(sparks.length);
    const cloud = new THREE.Points(geometry, this.sparkMaterial);
    // Its sparks move every frame, so no bounds hold it.
    cloud.frustumCulled = false;
    return {
      litAt: this.clock,
      lasts: Math.max(...sparks.map(({ shows, burns }) => shows + burns)),
      object: cloud,
      pose: (elapsed) => poseSparks(geometry, sparks, elapsed),
      dispose: () => geometry.dispose(),
    };
  }

  private glow(ground: THREE.Vector3, seed: number): Firework {
    const material = this.glowMaterial.clone();
    material.color.set(paletteAt(seed).spark);
    const plane = new THREE.Mesh(this.glowGeometry, material);
    plane.quaternion.copy(this.orientation);
    plane.position.copy(topOf(ground));
    return {
      litAt: this.clock,
      lasts: GLOW.from + GLOW.seconds,
      object: plane,
      pose: (elapsed) => {
        material.opacity = GLOW.opacity * Math.sin(Math.PI * THREE.MathUtils.clamp((elapsed - GLOW.from) / GLOW.seconds, 0, 1)) ** 2;
      },
      dispose: () => material.dispose(),
    };
  }
}

function letGo({ object, dispose }: Firework): void {
  object.removeFromParent();
  dispose();
}

/** Where a firework lit at the point on the ground ends its climb. */
function topOf({ x, y, z }: THREE.Vector3): THREE.Vector3 {
  return new THREE.Vector3(x, y + LIT_HEIGHT + CLIMB_METERS, z);
}

function paletteAt(index: number): (typeof PALETTE)[number] {
  return PALETTE[THREE.MathUtils.euclideanModulo(index, PALETTE.length)]!;
}

function sparksOf(ground: THREE.Vector3, seed: number): Spark[] {
  const lit = new THREE.Vector3(ground.x, ground.y + LIT_HEIGHT, ground.z);
  const climbing = Array.from({ length: CLIMB.points }, (_, index) => ({
    shows: index * CLIMB.apart,
    burns: CLIMB.seconds,
    climbs: true,
    from: lit,
    velocity: new THREE.Vector3(0, CLIMB.speed, 0),
    color: new THREE.Color(CLIMB.color).multiplyScalar(CLIMB.brightness * (1 - index / CLIMB.dimsOver)),
  }));
  const top = topOf(ground);
  const bursting = BURSTS.flatMap((burst, turn) => {
    const { spark, pale } = paletteAt(seed + turn);
    const from = top.clone().add(burst.from);
    return Array.from({ length: burst.sparks }, (_, index) => {
      const up = 1 - (2 * (index + 0.5)) / burst.sparks;
      const around = Math.sqrt(1 - up * up);
      const velocity = new THREE.Vector3(around * Math.cos(index * GOLDEN_ANGLE), up, around * Math.sin(index * GOLDEN_ANGLE)).multiplyScalar(
        burst.speed * (1 - SPARK.unevenness + SPARK.unevenness * Math.sin(index * 7)),
      );
      return Array.from({ length: SPARK.trail }, (__, behind) => ({
        shows: burst.at + behind * SPARK.trailApart,
        burns: SPARK.seconds,
        climbs: false,
        from,
        velocity,
        color: new THREE.Color(index % SPARK.paleEvery === 0 ? pale : spark).multiplyScalar(SPARK.brightness - behind * SPARK.trailDims),
      }));
    }).flat();
  });
  return [...climbing, ...bursting];
}

function cloudGeometry(points: number): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  for (const name of ['position', 'color']) {
    geometry.setAttribute(name, new THREE.BufferAttribute(new Float32Array(points * 3), 3).setUsage(THREE.DynamicDrawUsage));
  }
  return geometry;
}

/** Writes where each spark is `elapsed` seconds after the firework was lit and how bright. One that does not burn is black, which adds nothing. */
function poseSparks(geometry: THREE.BufferGeometry, sparks: readonly Spark[], elapsed: number): void {
  const positions = geometry.getAttribute('position') as THREE.BufferAttribute;
  const colors = geometry.getAttribute('color') as THREE.BufferAttribute;
  for (const [index, { shows, burns, climbs, from, velocity, color }] of sparks.entries()) {
    const burnt = elapsed - shows;
    if (burnt < 0 || burnt > burns) {
      colors.setXYZ(index, 0, 0, 0);
      continue;
    }
    const flown = climbs ? burnt : (1 - Math.exp(-SPARK.drag * burnt)) / SPARK.drag;
    const fallen = climbs ? 0 : SPARK.fall * burnt * burnt;
    positions.setXYZ(index, from.x + velocity.x * flown, from.y + velocity.y * flown - fallen, from.z + velocity.z * flown);
    const left = (1 - burnt / burns) ** BURN_POWER;
    colors.setXYZ(index, color.r * left, color.g * left, color.b * left);
  }
  positions.needsUpdate = true;
  colors.needsUpdate = true;
}

/** How far a texel lies from the texture's middle, 1 at its sides. */
function fromMiddle(u: number, v: number): number {
  return Math.hypot(u - 0.5, v - 0.5) * 2;
}

/** A spark's dot: white hot at its middle, gone at its rim. */
function sparkAlpha(u: number, v: number): number {
  const out = Math.min(1, fromMiddle(u, v));
  return out < 0.4 ? THREE.MathUtils.lerp(1, 0.65, out / 0.4) : THREE.MathUtils.lerp(0.65, 0, (out - 0.4) / 0.6);
}
