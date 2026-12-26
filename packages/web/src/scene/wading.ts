/**
 * What water does round a body that stands in it: a broken line of foam where the body leaves the water,
 * rings that open out from it, a ring left behind at every other step, and drops thrown up at a run. All
 * of it is one instanced mesh of flat quads lit as the ground is, so together it costs one draw, and none
 * while nobody wades. How deep a body stands is here too (`wadeDepth`): it is only drawn lower, so no rule
 * of movement knows of it.
 */
import * as THREE from 'three';
import { hashString, seededSequence } from '@somnio/core';
import type { Point } from '@somnio/core';
import { glslFloat } from './glsl';
import { WATER_SHORE_METERS } from './groundMaterials';

/** The name the marks' mesh carries. */
const WADING_NAME = 'somnio-wading';

/** How far down water has a body stand at its deepest, about to a dreamer's hips. */
const WADE_METERS = 0.2;
/** The most of a body's height the water takes, standing and as a fall or a pose has it lie or sit, so a small nightmare never goes under. */
const WADE_SHARE = { standing: 0.3, posed: 0.12 };
/** Water this shallow only wets the feet: nothing marks it. */
const MARKED_METERS = 0.03;
/** How quickly a body settles to the depth it stands at, for one put there at once, as by a water that rises. */
const WADE_EASE_SECONDS = 0.12;

/**
 * How far down a body of `height` stands in water so many meters from its shore: nothing at the shore, and
 * down a soft slope from there, so no step into it drops.
 */
export function wadeDepth(shoreMeters: number, height: number, posed: boolean): number {
  const share = posed ? WADE_SHARE.posed : WADE_SHARE.standing;
  return Math.min(WADE_METERS, height * share) * THREE.MathUtils.smoothstep(shoreMeters, 0, WATER_SHORE_METERS * 0.6);
}

/** One frame of a body's depth closing on the one it stands at. */
export function easedDepth(current: number, depth: number, dt: number): number {
  const eased = depth + (current - depth) * Math.exp(-dt / WADE_EASE_SECONDS);
  return Math.abs(depth - eased) < 0.001 ? depth : eased;
}

/** A body the water stands round this frame: its middle on the surface, how far it reaches there, how far down it stands, and whether it walks, or runs. */
export interface WadingBody {
  id: string;
  x: number;
  z: number;
  reach: number;
  depth: number;
  moving: boolean;
  running: boolean;
}

/** How many marks are drawn at once: a line round every body, then of the rings and the drops the newest. */
export const WADING_POOL_SIZE = 256;
/** Over the ground and the sea's sheet, over a body's shade, and under every ring and mark of the game's own. */
const WADING_LIFT = 0.04;
/** How far from a body's middle the line round it lies, and how far its rings open, each times the body's reach. */
const ROUND = { line: 1.02, opens: 2.1 };
/**
 * What a body leaves behind: a step each so many meters, a ring at every `ringSteps`th, off to the left and
 * the right by turns, how long a ring lasts, and how far it opens past the body's reach. One close behind
 * another, all alike, would lie there as a coil.
 */
const WAKE = { meters: 0.34, ringSteps: 2, aside: 0.17, seconds: 1.5, opens: 0.55 };
/** The drops a step throws up at a run, and as many times that as a body first plunges in: how long they fly, how fast out and up, in meters a second, how fast they fall, and how big they are. */
const SPRAY = { drops: 5, plunge: 3, seconds: 0.55, out: 0.75, up: 1.7, falls: 7, size: 0.028 };

/** What a quad draws, as its instance's first number says it to the shader. */
const KINDS = { round: 0, wake: 1, drop: 2 };

interface Ring {
  x: number;
  z: number;
  reach: number;
  strength: number;
  /** A number from 0 to 1 of its own, which says where its foam lies. */
  own: number;
  at: number;
}

interface Drop extends Point {
  vx: number;
  vz: number;
  up: number;
  size: number;
  at: number;
}

/** How far a body has waded since it came into the water: where it took its last step, and how many it has taken. */
interface Waded {
  stepped: Point;
  steps: number;
}

export class Wading {
  readonly root = new THREE.Group();
  private readonly mesh: THREE.InstancedMesh;
  /**
   * Four numbers an instance. The first is its kind and the third its strength. The second is how far on it
   * is, from 0 to 1, or for the line round a body the body's own number. The fourth is that line's radius as
   * a share of the quad, or for a ring left behind a number of its own.
   */
  private readonly marks = new THREE.InstancedBufferAttribute(new Float32Array(WADING_POOL_SIZE * 4), 4);
  private readonly clock: THREE.IUniform<number> = { value: 0 };
  private readonly matrix = new THREE.Matrix4();
  private rings: Ring[] = [];
  private drops: Drop[] = [];
  private readonly waded = new Map<string, Waded>();
  private count = 0;

  constructor() {
    const material = new THREE.MeshLambertMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
    material.onBeforeCompile = (shader) => {
      shader.uniforms['uWadeClock'] = this.clock;
      shader.vertexShader = `attribute vec4 aMark;\nvarying vec4 vMark;\nvarying vec2 vAt;\n${shader.vertexShader.replace(
        '#include <begin_vertex>',
        'vec3 transformed = position;\nvMark = aMark;\nvAt = position.xz;',
      )}`;
      shader.fragmentShader = `uniform float uWadeClock;\nvarying vec4 vMark;\nvarying vec2 vAt;\n${shader.fragmentShader.replace('#include <color_fragment>', WADING_FRAGMENT)}`;
    };
    material.customProgramCacheKey = () => WADING_NAME;
    const geometry = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
    geometry.setAttribute('aMark', this.marks.setUsage(THREE.DynamicDrawUsage));
    this.mesh = new THREE.InstancedMesh(geometry, material, WADING_POOL_SIZE);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.name = WADING_NAME;
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.mesh.receiveShadow = true;
    // The bodies move every frame, so no bounds hold it.
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -0.5;
    this.root.add(this.mesh);
  }

  /** Marks the water round these bodies and no others. `seconds` is the look's clock, which stands under reduced motion: no ring opens then, and nothing splashes. */
  tick(bodies: readonly WadingBody[], seconds: number, still: boolean): void {
    this.clock.value = seconds % CLOCK_WRAPS;
    this.rings = this.rings.filter(({ at }) => seconds - at < WAKE.seconds);
    this.drops = this.drops.filter(({ at }) => seconds - at < SPRAY.seconds);
    if (!still) for (const body of bodies) this.stir(body, seconds);
    const here = new Set(bodies.map(({ id }) => id));
    for (const id of this.waded.keys()) if (!here.has(id)) this.waded.delete(id);

    this.count = 0;
    for (const { id, x, z, reach, depth } of bodies) {
      const strength = Math.min(1, (depth - MARKED_METERS) / 0.08);
      if (strength > 0) this.lay(x, WADING_LIFT, z, reach * ROUND.opens, KINDS.round, ownNumber(id), strength, ROUND.line / ROUND.opens);
    }
    for (const mark of [...this.rings, ...this.drops].sort((one, other) => other.at - one.at)) {
      const ago = seconds - mark.at;
      if ('up' in mark) this.layDrop(mark, ago);
      else
        this.lay(mark.x, WADING_LIFT, mark.z, mark.reach + WAKE.opens * Math.sqrt(ago / WAKE.seconds), KINDS.wake, ago / WAKE.seconds, mark.strength, mark.own);
    }
    this.mesh.count = this.count;
    this.mesh.visible = this.count > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.marks.needsUpdate = true;
  }

  /** Forgets what is under way, as another space comes in. */
  clear(): void {
    this.rings = [];
    this.drops = [];
    this.waded.clear();
  }

  /** Counts a step each `WAKE.meters` a body wades, which leaves a ring behind now and then and throws up drops as it runs, more as it first comes in. */
  private stir({ id, x, z, reach, depth, moving, running }: WadingBody, seconds: number): void {
    if (depth <= 0) return;
    const before = this.waded.get(id);
    if (before === undefined) {
      this.waded.set(id, { stepped: { x, z }, steps: 0 });
      return;
    }
    const [dx, dz] = [x - before.stepped.x, z - before.stepped.z];
    const gone = Math.hypot(dx, dz);
    if (!moving || gone < WAKE.meters) return;
    before.stepped = { x, z };
    before.steps += 1;
    // A body put elsewhere at once waded none of the way there.
    if (gone > 4 * WAKE.meters || depth <= MARKED_METERS) return;
    const speed = [dx / gone, dz / gone] as const;
    const next = seededSequence(hashString(`${id}/${before.steps}`));
    if (before.steps % WAKE.ringSteps === 1) {
      const aside = (before.steps % (2 * WAKE.ringSteps) === 1 ? WAKE.aside : -WAKE.aside) * (0.6 + 0.8 * next());
      this.rings.push({
        x: x - dx / 2 - speed[1] * aside,
        z: z - dz / 2 + speed[0] * aside,
        reach: reach * (0.45 + 0.45 * next()),
        strength: (running ? 0.9 : 0.6) * (0.7 + 0.3 * next()),
        own: next(),
        at: seconds,
      });
    }
    if (!running) return;
    const drops = SPRAY.drops * (before.steps <= 2 ? SPRAY.plunge : 1);
    for (let drop = 0; drop < drops; drop += 1) {
      const turn = next() * Math.PI * 2;
      const out = SPRAY.out * (0.3 + 0.7 * next());
      this.drops.push({
        x: x + Math.sin(turn) * reach * 0.7,
        z: z + Math.cos(turn) * reach * 0.7,
        vx: Math.sin(turn) * out + speed[0] * 0.6,
        vz: Math.cos(turn) * out + speed[1] * 0.6,
        up: SPRAY.up * (0.5 + 0.5 * next()),
        size: SPRAY.size * (0.5 + 0.8 * next()),
        at: seconds,
      });
    }
  }

  private layDrop({ x, z, vx, vz, up, size }: Drop, flown: number): void {
    const height = up * flown - (SPRAY.falls / 2) * flown ** 2;
    if (height > -0.02) this.lay(x + vx * flown, WADING_LIFT + height, z + vz * flown, size, KINDS.drop, flown / SPRAY.seconds, 1, 1);
  }

  /** Draws a mark, or nothing once the pool is full, so what is laid first is what is kept. */
  private lay(x: number, y: number, z: number, half: number, kind: number, on: number, strength: number, shape: number): void {
    if (this.count === WADING_POOL_SIZE) return;
    this.mesh.setMatrixAt(this.count, this.matrix.makeScale(half, half, half).setPosition(x, y, z));
    this.marks.setXYZW(this.count, kind, on, strength, shape);
    this.count += 1;
  }

  /** Compiles the marks' program, so the first body in water compiles nothing. */
  async compile(renderer: Pick<THREE.WebGLRenderer, 'compileAsync'>, camera: THREE.Camera, scene: THREE.Scene): Promise<void> {
    await renderer.compileAsync(this.root, camera, scene);
  }
}

/** After how many seconds the marks' clock starts over: whole turns of all that runs by it. */
const CLOCK_WRAPS = 2000;

/** How many seconds a ring takes to open out from a body that stands. */
const OPENS_SECONDS = 2.5;

/** A number from 0 to 1 of the body's own, so two side by side stir the water at times of their own. */
function ownNumber(id: string): number {
  return hashString(id) / 2 ** 32;
}

/** Each mark as foam of its own cover, by its kind. `vAt` runs from -1 to 1 over the quad. */
const WADING_FRAGMENT = /* glsl */ `
float wadeOut = length(vAt), wadeTurn = atan(vAt.y, vAt.x), wadeCover = 0.0;
if (vMark.x < 0.5) {
  // The line round the body, thicker and thinner along itself, and two rings opening out from it by turns.
  float own = vMark.y * 6.2832;
  float rag = sin(wadeTurn * 3.0 + own + uWadeClock * 3.1416 * 0.5) * 0.5 + sin(wadeTurn * 5.0 - own * 2.0 - uWadeClock * 3.1416 * 0.7) * 0.5;
  float line = vMark.w * (1.0 + 0.05 * rag);
  wadeCover = (1.0 - smoothstep(0.02, 0.055 + 0.02 * rag, abs(wadeOut - line))) * (0.75 + 0.25 * rag);
  for (int ring = 0; ring < 2; ring++) {
    float age = fract(uWadeClock / ${glslFloat(OPENS_SECONDS)} + vMark.y + 0.5 * float(ring));
    float at = mix(vMark.w, 0.96, age);
    wadeCover = max(wadeCover, (1.0 - smoothstep(0.0, 0.035, abs(wadeOut - at))) * (1.0 - age) * smoothstep(0.0, 0.15, age) * 0.5);
  }
} else if (vMark.x < 1.5) {
  float thin = mix(0.12, 0.05, vMark.y);
  wadeCover = (1.0 - smoothstep(0.0, thin, abs(wadeOut - 1.0 + thin))) * (1.0 - vMark.y) * (1.0 - vMark.y);
  // Foam lies along parts of it alone, at places of its own.
  float own = vMark.w * 6.2832;
  wadeCover *= smoothstep(-0.6, 0.35, sin(wadeTurn * 2.0 + own) * 0.6 + sin(wadeTurn * 3.0 - own * 2.0 + vMark.y) * 0.5);
} else {
  wadeCover = 1.0 - smoothstep(0.7, 1.0, wadeOut);
}
wadeCover *= vMark.z;
if (wadeCover < 0.01) discard;
diffuseColor = vec4(${[0.9, 0.99, 0.96].map(glslFloat).join(', ')}, wadeCover);
`;
