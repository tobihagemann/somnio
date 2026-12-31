/**
 * A pile of coins on the ground, in one of the shapes poured for its size (`POURED_PILES`): every coin an
 * instance of one mesh, and the pouch beside a great many a mesh of its own.
 *
 * Thrown, the coins leave one after another, each by itself. A coin leaves tipped by less than half a
 * turn and levels out in the air, to within `TOUCH_TIP` of how it comes to rest. So none flips or rocks on
 * the ground, which at a coin's size reads as flicker. A coin that ends on the ground touches down inside
 * its place, hops once, and slides out to it, by as much of the way as no step cuts off. One that ends on
 * others comes down where it lies.
 *
 * The ground rises in mounds and steps, so each coin and the pouch lie over the highest ground under them, at
 * rest and all along the slide.
 *
 * Every pile shares the coin model's geometry and material, and owns its mesh's instances alone, which
 * `dispose` frees.
 */
import * as THREE from 'three';
import { COIN, POUCH_RADIUS, POURED_PILES, clamp, coinPileSize, seededSequence } from '@somnio/core';
import type { CoinPileSize, CoinRest, Point } from '@somnio/core';
import { prototypeMeshesOf } from './modelAssets';

/** The gold the coin model is painted in, the palest a coin is drawn in, and the golds the coins are drawn in. */
const MODEL_GOLD = 0xf6ca58;
const GOLDS = [0xf0b93e, 0xe3a530, MODEL_GOLD, 0xd9972b];
/** How far over the ground a pile lies, so no coin's face lies in the floor's. */
const GROUND_CLEARANCE = 0.012;
/** A coin whose middle lies lower than this in its pile lies on the ground rather than on others. */
const ON_GROUND = 0.04;

/** The last coin leaves this long after the first: `least`, and `each` more for every coin, up to `most`. */
const LEAVE_SECONDS = { least: 0.12, each: 0.012, most: 0.55 };
/** How much later than its turn a coin may leave, and how much longer than the quickest it may fly. */
const LEAVE_SPREAD = 0.05;
const FLIGHT_SPREAD = 0.14;
/** How high a coin rises, in shares of the throw's rise. */
const RISE_SHARE = { least: 0.55, most: 1.45 };
/** How far a coin is tipped as it leaves, in radians, and as it touches down, just under 13 degrees. */
const LEAVE_TIP = { least: 1.1, most: 2.6 };
const TOUCH_TIP = 0.22;
/** How long a coin hops as it touches down, which levels it, and how high: one on the ground, and one on others. */
const HOP_SECONDS = 0.16;
const HOP_HEIGHT = { ground: 0.045, stacked: 0.018 };
/** How long a coin on the ground slides out to its place, and from how far inside it. */
const SLIDE_SECONDS = 0.42;
const SLIDE_METERS = { least: 0.12, most: 0.32 };
/** How closely the ground along a slide is read, and the slope past which it is a step, which no coin slides across. No mound is as steep. */
const SLIDE_STRIDE = 0.01;
const STEP_SLOPE = 2.5;

/** How the pouch flies: for how long, how high, and tipped back how far as it leaves. It is squashed as it lands, most at `at` and for `half` either side of that. */
const POUCH_FLIGHT = { seconds: 0.5, rise: 0.35, tip: -1.2 };
const POUCH_SQUASH = { at: 0.56, half: 0.09, wider: 0.12, lower: 0.2 };

const UNIT_SCALE = new THREE.Vector3(1, 1, 1);
const UNSEEN_SCALE = new THREE.Vector3(1e-4, 1e-4, 1e-4);
const UP = new THREE.Vector3(0, 1, 0);

/** How the coins of a pile fly: the quickest for `seconds`, and the middling one `rise` meters over its line. */
export interface CoinArc {
  seconds: number;
  rise: number;
}

/** What a pile is drawn from, a clone of each model: the coin, and the pouch where its size has one. */
export interface CoinPieces {
  coin: THREE.Object3D;
  pouch: THREE.Object3D | undefined;
}

/** The highest ground under a level disc of `radius` about a point of the world (`groundHeightUnder`). */
export type GroundUnder = (point: Point, radius: number) => number;

/** Where the middle of a coin's underside comes to rest, from the pile's own point, how far that lies over the ground under it, and how the coin is turned. */
interface Rest {
  at: THREE.Vector3;
  lift: number;
  turn: THREE.Quaternion;
}

/** One coin's way: when it leaves and how long and high it flies, how it is tipped, and how far inside its place it touches down. */
interface Way {
  leaves: number;
  flies: number;
  rise: number;
  axis: THREE.Vector3;
  tip: number;
  hop: number;
  inside: Point;
}

/** Whether a pile of `amount` coins has a pouch beside it. */
export function hasPouch(amount: number): boolean {
  return POURED_PILES[coinPileSize(amount).id].some(({ pouch }) => pouch !== undefined);
}

/** The coin model as a pile draws it: one mesh of a coin in each of the golds, sharing the model's geometry and material. */
export function coinMesh(coin: THREE.Object3D, golds: readonly number[] = [MODEL_GOLD]): THREE.InstancedMesh {
  const { geometry, material } = prototypeMeshesOf(coin)[0]!;
  const mesh = new THREE.InstancedMesh(geometry, material, golds.length);
  const painted = new THREE.Color(MODEL_GOLD);
  golds.forEach((gold, index) => {
    const color = new THREE.Color(gold);
    mesh.setColorAt(index, color.setRGB(color.r / painted.r, color.g / painted.g, color.b / painted.b));
  });
  return mesh;
}

export class CoinPile {
  /** Holds what the pile draws, from the pile's own point, level and unturned. */
  readonly root = new THREE.Group();
  readonly size: CoinPileSize;
  private readonly at: { x: number; z: number; height: number };
  private readonly groundUnder: GroundUnder;
  private readonly random: () => number;
  private readonly rests: Rest[];
  private readonly coins: THREE.InstancedMesh;
  private readonly pouch: { model: THREE.Object3D; rest: THREE.Vector3; height: number } | undefined;
  /** How the coins thrown fly, or `undefined` while the pile lies still. */
  private ways: Way[] | undefined;

  private readonly matrix = new THREE.Matrix4();
  private readonly position = new THREE.Vector3();
  private readonly turn = new THREE.Quaternion();

  /** A pile of `amount` coins lying at `at`. The `seed` chooses its shape, how it is turned, and its coins' golds and ways. */
  constructor(amount: number, seed: number, at: { x: number; z: number; height: number }, pieces: CoinPieces, groundUnder: GroundUnder) {
    this.at = at;
    this.groundUnder = groundUnder;
    this.random = seededSequence(seed);
    this.size = coinPileSize(amount);
    const shapes = POURED_PILES[this.size.id];
    const { coins, pouch } = shapes[Math.floor(this.random() * shapes.length)]!;
    // The pouch's front faces the camera, so a pile that has one is not turned.
    const turned = new THREE.Quaternion().setFromAxisAngle(UP, pouch === undefined ? this.random() * Math.PI * 2 : 0);
    this.rests = coins.map((coin) => this.restOf(coin, turned));
    this.coins = coinMesh(
      pieces.coin,
      coins.map(() => GOLDS[Math.floor(this.random() * GOLDS.length)]!),
    );
    this.coins.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.root.add(this.coins);
    if (pouch !== undefined && pieces.pouch !== undefined) {
      const rest = new THREE.Vector3(pouch.x, GROUND_CLEARANCE + this.groundAt(pouch, POUCH_RADIUS), pouch.z);
      this.pouch = { model: pieces.pouch, rest, height: new THREE.Box3().setFromObject(pieces.pouch).max.y };
      this.root.add(pieces.pouch);
    }
    this.lie();
    // Measured from the coins as discs, since three boxes each turned coin's own box, which stands wider than the coin.
    this.coins.boundingBox = new THREE.Box3();
    for (const component of [0, 1, 2]) {
      const { from, to } = this.reachAlong(new THREE.Vector3().setComponent(component, 1));
      this.coins.boundingBox.min.setComponent(component, from);
      this.coins.boundingBox.max.setComponent(component, to);
    }
    this.coins.boundingSphere = this.coins.boundingBox.getBoundingSphere(new THREE.Sphere());
  }

  /** How far the pile at rest reaches along a unit vector of the world, from the pile's own point. */
  reachAlong(axis: THREE.Vector3): { from: number; to: number } {
    const reach = { from: Infinity, to: -Infinity };
    const spread = (middle: THREE.Vector3, facing: THREE.Vector3, radius: number): void => {
      const along = middle.dot(axis);
      const half = radius * Math.sqrt(Math.max(0, 1 - facing.dot(axis) ** 2));
      reach.from = Math.min(reach.from, along - half);
      reach.to = Math.max(reach.to, along + half);
    };
    const facing = new THREE.Vector3();
    const middle = new THREE.Vector3();
    for (const rest of this.rests) {
      facing.copy(UP).applyQuaternion(rest.turn);
      spread(middle.copy(rest.at), facing, COIN.radius);
      spread(middle.addScaledVector(facing, COIN.thickness), facing, COIN.radius);
    }
    if (this.pouch !== undefined) {
      spread(this.pouch.rest, UP, POUCH_RADIUS);
      spread(middle.copy(this.pouch.rest).addScaledVector(UP, this.pouch.height), UP, POUCH_RADIUS);
    }
    return reach;
  }

  /** When each coin thrown in `arc` first touches the ground, in seconds after the pile is let go. */
  touches(arc: CoinArc): number[] {
    return this.waysOf(arc).map(({ leaves, flies }) => leaves + flies);
  }

  /** Whether a coin thrown in `arc` has touched the ground `elapsed` seconds after the pile was let go. */
  touched(elapsed: number, arc: CoinArc): boolean {
    return this.touches(arc).some((at) => elapsed >= at);
  }

  /** Poses the pile `elapsed` seconds after it was let go at `from`, a point from the pile's own, thrown in `arc`. Answers whether it still moves; one that does not lies as it came to rest. */
  fly(elapsed: number, from: THREE.Vector3, arc: CoinArc): boolean {
    const ways = this.waysOf(arc);
    const moves = ways.some(({ leaves, flies, inside }) => elapsed < leaves + flies + (inside.x === 0 && inside.z === 0 ? HOP_SECONDS : SLIDE_SECONDS));
    if (!moves && (this.pouch === undefined || elapsed >= POUCH_SQUASH.at + POUCH_SQUASH.half)) {
      this.lie();
      return false;
    }
    // Its bounds hold it at rest alone.
    this.coins.frustumCulled = false;
    ways.forEach((way, index) => this.poseCoin(index, way, elapsed - way.leaves, from));
    this.coins.instanceMatrix.needsUpdate = true;
    if (this.pouch !== undefined) posePouch(this.pouch, elapsed, from);
    return true;
  }

  /** Lays every coin and the pouch where they rest. */
  lie(): void {
    this.ways = undefined;
    this.coins.frustumCulled = true;
    this.rests.forEach((rest, index) => {
      this.coins.setMatrixAt(index, this.matrix.compose(rest.at, rest.turn, UNIT_SCALE));
    });
    this.coins.instanceMatrix.needsUpdate = true;
    if (this.pouch === undefined) return;
    this.pouch.model.position.copy(this.pouch.rest);
    this.pouch.model.rotation.x = 0;
    this.pouch.model.scale.copy(UNIT_SCALE);
  }

  /** Frees the instances. The coin's geometry and material and the pouch are the models' own. */
  dispose(): void {
    this.coins.dispose();
  }

  private poseCoin(index: number, way: Way, since: number, from: THREE.Vector3): void {
    const rest = this.rests[index]!;
    if (since < 0) {
      this.coins.setMatrixAt(index, this.matrix.compose(from, rest.turn, UNSEEN_SCALE));
      return;
    }
    const { position, turn } = this;
    const flown = since / way.flies;
    const hopped = clamp((since - way.flies) / HOP_SECONDS, 0, 1);
    const slid = clamp((since - way.flies) / SLIDE_SECONDS, 0, 1);
    const short = 1 - easedOut(slid);
    position.set(rest.at.x + way.inside.x * short, 0, rest.at.z + way.inside.z * short);
    position.y = rest.lift + this.groundAt(position, COIN.radius);
    turn.setFromAxisAngle(way.axis, TOUCH_TIP * (1 - easedOut(hopped))).multiply(rest.turn);
    // A coin tipped further than it rests hangs its rim lower, and lies that much higher over the ground.
    position.y += Math.max(0, rimHang(turn) - rimHang(rest.turn)) + way.hop * 4 * hopped * (1 - hopped);
    if (flown < 1) {
      position.lerpVectors(from, position, flown);
      position.y += way.rise * 4 * flown * (1 - flown);
      turn.setFromAxisAngle(way.axis, THREE.MathUtils.lerp(way.tip, TOUCH_TIP, flown)).multiply(rest.turn);
    }
    this.coins.setMatrixAt(index, this.matrix.compose(position, turn, UNIT_SCALE));
  }

  private restOf({ position, turn }: CoinRest, turned: THREE.Quaternion): Rest {
    const at = new THREE.Vector3(position.x, position.y, position.z).applyQuaternion(turned);
    const lift = at.y + GROUND_CLEARANCE;
    at.y = lift + this.groundAt(at, COIN.radius);
    return { at, lift, turn: turned.clone().multiply(new THREE.Quaternion(turn.x, turn.y, turn.z, turn.w)) };
  }

  private groundAt({ x, z }: Point, radius: number): number {
    return this.groundUnder({ x: this.at.x + x, z: this.at.z + z }, radius) - this.at.height;
  }

  private waysOf(arc: CoinArc): Way[] {
    this.ways ??= this.rests.map((rest, index) => this.wayOf(rest, index / this.rests.length, arc));
    return this.ways;
  }

  private wayOf(rest: Rest, turn: number, arc: CoinArc): Way {
    const { random } = this;
    const between = ({ least, most }: { least: number; most: number }): number => least + random() * (most - least);
    const onGround = rest.lift < ON_GROUND + GROUND_CLEARANCE;
    const reach = Math.hypot(rest.at.x, rest.at.z);
    const inward = Math.min(reach, between(SLIDE_METERS));
    return {
      leaves: turn * Math.min(LEAVE_SECONDS.most, LEAVE_SECONDS.least + this.rests.length * LEAVE_SECONDS.each) + random() * LEAVE_SPREAD,
      flies: arc.seconds + random() * FLIGHT_SPREAD,
      rise: arc.rise * between(RISE_SHARE),
      axis: new THREE.Vector3(random() - 0.5, 0, random() - 0.5).normalize(),
      tip: between(LEAVE_TIP),
      hop: onGround ? HOP_HEIGHT.ground : HOP_HEIGHT.stacked,
      inside: onGround && reach > 0 ? this.clearRun(rest.at, { x: (-rest.at.x / reach) * inward, z: (-rest.at.z / reach) * inward }) : { x: 0, z: 0 },
    };
  }

  /** As much of the way `inward` from a coin's place `from` as the ground runs on without a step. */
  private clearRun(from: Point, inward: Point): Point {
    const meters = Math.hypot(inward.x, inward.z);
    const strides = Math.ceil(meters / SLIDE_STRIDE);
    const along = (stride: number): Point => ({ x: (inward.x * stride) / strides, z: (inward.z * stride) / strides });
    let height = this.groundAt(from, COIN.radius);
    for (let stride = 1; stride <= strides; stride += 1) {
      const { x, z } = along(stride);
      const next = this.groundAt({ x: from.x + x, z: from.z + z }, COIN.radius);
      if (Math.abs(next - height) > (STEP_SLOPE * meters) / strides) return along(stride - 1);
      height = next;
    }
    return inward;
  }
}

/** How far the rim of a coin turned so hangs below its middle. */
function rimHang({ x, z }: THREE.Quaternion): number {
  const facing = 1 - 2 * (x * x + z * z);
  return COIN.radius * Math.sqrt(Math.max(0, 1 - facing * facing));
}

function easedOut(share: number): number {
  return 1 - (1 - share) ** 3;
}

function posePouch({ model, rest }: { model: THREE.Object3D; rest: THREE.Vector3 }, elapsed: number, from: THREE.Vector3): void {
  const flown = Math.min(1, elapsed / POUCH_FLIGHT.seconds);
  model.position.lerpVectors(from, rest, flown);
  model.position.y += POUCH_FLIGHT.rise * 4 * flown * (1 - flown);
  model.rotation.x = (1 - flown) * POUCH_FLIGHT.tip;
  const squash = Math.max(0, 1 - Math.abs(elapsed - POUCH_SQUASH.at) / POUCH_SQUASH.half);
  model.scale.set(1 + POUCH_SQUASH.wider * squash, 1 - POUCH_SQUASH.lower * squash, 1 + POUCH_SQUASH.wider * squash);
}
