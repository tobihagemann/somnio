/**
 * The looks of the three boss moves that in a larger party fell a healthy dreamer in one blow, drawn
 * round their red area: Aestas' High Noon, Ver's Bloom, and the Necromancer's wail. Each grows more
 * threatening over its warning, strikes as nobody could live through, and leaves its trace for a few
 * seconds.
 *
 * High Noon takes the light off the whole beach and draws it onto one place, where it comes down as a
 * pillar and burns the sand. Bloom pushes buds up all over its ring, which burst open at once among
 * thorns, while a curtain of green light stands round its safe heart. The wail draws the dead in
 * toward the Necromancer in a spreading dark, then tears them out past the circle and leaves frost.
 *
 * Every look is a group the combat effects pool. It draws in at most four calls, adds no light, casts no
 * shadow, and is moved by its uniforms and the scale of its columns alone. `lay` places it, once a cast,
 * and `draw` shows it at a `Moment`. Its colors are written as the screen shows them, blended there, so
 * its shaders convert none.
 */
import * as THREE from 'three';
import { TELEGRAPHS, clamp, seededSequence } from '@somnio/core';
import type { Point } from '@somnio/core';
import { easeOutCubic as easeOut } from './animation';
import { TOWARD_CAMERA } from './cameraVectors';
import { EVERYWHERE, KEEP_TO_FLOOR_GLSL, keptToFloor } from './floorBounds';
import { GROUND_NOISE_GLSL } from './groundMaterials';
import { noiseLattice } from './noiseLattice';

/** A move at one moment of its warning, or after it struck. */
export interface Moment {
  /** How far its warning has run, 0 to 1. */
  gathered: number;
  /** The seconds since its warning began. */
  seconds: number;
  /** The seconds since it struck, or `undefined` before. */
  struck: number | undefined;
  /** Whether it holds still, as under reduced motion: it grows stronger and fades, but nothing in it moves or flashes. */
  still: boolean;
}

export interface Lay {
  x: number;
  z: number;
  /** The height of the ground drawn at a point. */
  groundAt: (point: Point) => number;
  /** Whether there is floor at a point, as there is everywhere outdoors. */
  onFloor: (point: Point) => boolean;
}

export abstract class DeadlyLook extends THREE.Group {
  /** Places it round its point, `lift` over the ground there. */
  abstract lay(lay: Lay, lift: number): void;
  /** Shows it at a moment, and answers whether it still shows. */
  abstract draw(moment: Moment): boolean;
}

const smoothstep = THREE.MathUtils.smoothstep;
const lerp = THREE.MathUtils.lerp;

/** A color as the screen shows it, for a shader that converts none. */
export function shown(hex: number): THREE.Vector3 {
  return new THREE.Vector3(((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255);
}

/** The ground's noise, and the same laid round a circle, `cells` to a `turn` and `aside` past it, meeting itself where the turn closes. */
const NOISE_GLSL = /* glsl */ `
  ${GROUND_NOISE_GLSL}
  float aroundNoise(float turn, float cells, float aside, float y) {
    return mix(groundNoise(vec2(turn * cells + aside, y)), groundNoise(vec2((turn - 1.0) * cells + aside, y)), smoothstep(0.92, 1.0, turn));
  }`;

/** Covers by its alpha and adds its color over that, so one material both darkens and lights. */
const COVER_AND_LIGHT = { transparent: true, depthWrite: false, premultipliedAlpha: true, toneMapped: false } as const;

/** A flat quad 2 units across, its plane's x and y the space's x and north. */
const GROUND_QUAD = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);

const GROUND_VERTEX = /* glsl */ `
  varying vec2 vAt; varying vec2 vWorld;
  uniform float uReach;
  void main() {
    vec4 world = modelMatrix * vec4(position.x * uReach, 0.0, position.z * uReach, 1.0);
    vAt = position.xz * uReach; vWorld = world.xz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }`;

function groundMesh(material: THREE.ShaderMaterial): THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> {
  const mesh = new THREE.Mesh(GROUND_QUAD, material);
  // Under the red area, which keeps its edge and its fill.
  mesh.renderOrder = 2;
  mesh.frustumCulled = false;
  return mesh;
}

/** A look's own copy of a material, which reads the one lattice of noise the ground does rather than a copy of it. */
function copyOf(material: THREE.ShaderMaterial): THREE.ShaderMaterial {
  const copy = material.clone();
  if (copy.uniforms['uNoiseLattice'] !== undefined) copy.uniforms['uNoiseLattice'].value = noiseLattice();
  return copy;
}

/** The value a material's uniform holds, to change in place. */
function uniformOf<T>(material: THREE.ShaderMaterial, name: string): T {
  return material.uniforms[name]!.value as T;
}

function set(material: THREE.ShaderMaterial, values: Readonly<Record<string, number>>): void {
  for (const [name, value] of Object.entries(values)) material.uniforms[name]!.value = value;
}

// The column of light.

/**
 * An upright column of light round +Y, of radius 1 and height 1 at scale 1 and open at both ends. Its far
 * half is drawn `uFar` strong and its near half `uNear`, so a body standing in it stands against its
 * light rather than under it. `uSoft` thins it toward its sides, as a shaft of light is, and at 0 it
 * is a curtain, even all round. Streaks run down it at `uFall` meters a second, and it fades up its height
 * from `uFade` on.
 */
const COLUMN_GEOMETRY = new THREE.CylinderGeometry(1, 1, 1, 40, 1, true).translate(0, 0.5, 0);
const COLUMN_MATERIAL = new THREE.ShaderMaterial({
  ...COVER_AND_LIGHT,
  side: THREE.DoubleSide,
  forceSinglePass: true,
  uniforms: {
    uNoiseLattice: { value: null },
    uColor: { value: new THREE.Vector3(1, 1, 1) },
    uFar: { value: 0 },
    uNear: { value: 0 },
    uCover: { value: 0.35 },
    uSoft: { value: 1 },
    uFoot: { value: 0 },
    uFade: { value: 0.7 },
    uStreaks: { value: 0 },
    uT: { value: 0 },
    uFall: { value: 9 },
    uHeight: { value: 1 },
  },
  vertexShader: /* glsl */ `
    varying float vSide; varying float vUp; varying float vTurn;
    void main() {
      // The camera never rolls, so how squarely a wall faces it is its normal's depth alone.
      vSide = abs(normalize((viewMatrix * vec4(normalize(mat3(modelMatrix) * vec3(position.x, 0.0, position.z)), 0.0)).xyz).z) * 1.41421356;
      vUp = position.y; vTurn = uv.x;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    ${NOISE_GLSL}
    uniform vec3 uColor; uniform float uFar, uNear, uCover, uSoft, uFoot, uFade, uStreaks, uT, uFall, uHeight;
    varying float vSide; varying float vUp; varying float vTurn;
    void main() {
      // A shaft's foot fades, the near half's always and the far half's by uFoot, so it ends in no edge on the ground.
      float foot = smoothstep(0.0, 1.8, vUp * uHeight);
      float strength = gl_FrontFacing ? uNear * mix(1.0, foot, uSoft) : uFar * mix(1.0, foot, uFoot);
      float soft = mix(1.0, smoothstep(0.0, 0.9, vSide), uSoft);
      // The turn runs there and back, so the streaks meet themselves where it closes.
      float streak = groundNoise(vec2(abs(2.0 * vTurn - 1.0) * 23.0, vUp * uHeight * 0.16 + uT * uFall * 0.16));
      float light = strength * soft * (1.0 - smoothstep(uFade, 1.0, vUp)) * mix(1.0, 0.45 + 1.1 * smoothstep(0.35, 0.8, streak), uStreaks);
      if (light <= 0.004) discard;
      gl_FragColor = vec4(uColor * min(light, 1.0), uCover * min(light, 1.0));
    }`,
});

type Column = THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;

function column(order: number): Column {
  const mesh = new THREE.Mesh(COLUMN_GEOMETRY, copyOf(COLUMN_MATERIAL));
  mesh.renderOrder = order;
  mesh.frustumCulled = false;
  return mesh;
}

/** Shows a column of light of `radius` and `height`, or hides one with no light. */
function shine(
  mesh: Column,
  { radius, height, color, ...values }: { radius: number; height: number; color: THREE.Vector3; uFar: number; uNear: number; uT: number },
): void {
  mesh.visible = values.uFar + values.uNear > 0.004;
  if (!mesh.visible) return;
  mesh.scale.set(radius, height, radius);
  uniformOf<THREE.Vector3>(mesh.material, 'uColor').copy(color);
  set(mesh.material, { ...values, uHeight: height });
}

// What bursts out.

/** How a burst's pieces fly: from a ring `from` to `to` meters out, each `speed` out and `up`, `drag` slowing them and `pull` bringing them down. */
interface Burst {
  from: number;
  to: number;
  speed: number;
  up: number;
  drag: number;
  pull: number;
  size: number;
  /** How much a piece sways as it falls. */
  sway: number;
  /** How soon one that is down is gone into the ground, 0 for one that lies. */
  sinks: number;
  /** When it begins to fade, and when it is gone. */
  fades: number;
  gone: number;
  colors: readonly [number, number];
  /** The color a piece glows in as it leaves, cooling over `cools` seconds, black for none. */
  glow: number;
  cools: number;
}

const BURST_MATERIAL = new THREE.ShaderMaterial({
  ...COVER_AND_LIGHT,
  side: THREE.DoubleSide,
  forceSinglePass: true,
  uniforms: {
    uT: { value: 0 },
    uRing: { value: new THREE.Vector2(0, 1) },
    uFly: { value: new THREE.Vector4(1, 1, 1, 1) },
    uSize: { value: 1 },
    uSway: { value: 0 },
    uSinks: { value: 0 },
    uAlpha: { value: 1 },
    uCooled: { value: 1 },
    uFrom: { value: new THREE.Vector3() },
    uTo: { value: new THREE.Vector3() },
    uGlow: { value: new THREE.Vector3() },
  },
  vertexShader: /* glsl */ `
    attribute vec4 aSeed; attribute vec4 aMore;
    uniform float uT, uSize, uSway, uSinks; uniform vec2 uRing; uniform vec4 uFly; uniform vec3 uFrom, uTo;
    varying vec3 vColor;
    vec3 turned(vec3 v, vec3 axis, float angle) { return v * cos(angle) + cross(axis, v) * sin(angle) + axis * dot(axis, v) * (1.0 - cos(angle)); }
    void main() {
      vec2 out_ = vec2(sin(aSeed.x * 6.2831853), cos(aSeed.x * 6.2831853));
      float start = sqrt(mix(uRing.x * uRing.x, uRing.y * uRing.y, aSeed.y));
      float slowed = (1.0 - exp(-uFly.z * uT)) / uFly.z;
      float along = start + uFly.x * (0.35 + 0.9 * aSeed.z) * slowed;
      float rises = uFly.y * (0.45 + 0.75 * aSeed.w);
      float high = (rises + uFly.w / uFly.z) * slowed - uFly.w / uFly.z * uT;
      float lies = step(high, 0.0);
      vec3 at = vec3(out_.x * along, max(high, 0.0) + 0.02, out_.y * along);
      float air = 1.0 - lies;
      at.xz += uSway * air * vec2(sin(uT * 2.3 + aMore.x * 6.28), cos(uT * 1.9 + aMore.y * 6.28)) * min(uT, 1.0);
      vec3 axis = normalize(aMore.xyz - 0.5 + 0.001);
      float angle = (uT * (3.0 + 7.0 * aMore.w)) * air + aMore.x * 6.28;
      // Down, it goes into the ground.
      float grown = uSize * (0.35 + 1.25 * aMore.y * aMore.y) * clamp(1.0 + min(high, 0.0) * uSinks, 0.0, 1.0);
      vec3 piece = turned(position, axis, angle), facing = turned(normal, axis, angle);
      if (lies > 0.5) { piece = vec3(position.x, 0.15 * position.y, position.z); facing = vec3(0.0, 1.0, 0.0); }
      float lit = 0.62 + 0.38 * abs(dot(normalize(facing), normalize(vec3(0.5, 0.8, 0.35))));
      vColor = mix(uFrom, uTo, aMore.z) * lit;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(at + piece * grown, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    uniform float uAlpha, uCooled; uniform vec3 uGlow; varying vec3 vColor;
    void main() { gl_FragColor = vec4((vColor + uGlow * (1.0 - uCooled)) * uAlpha, uAlpha); }`,
});

/** One geometry's piece, repeated `pieces` times, each with random numbers of its own. */
function burstGeometry(piece: THREE.BufferGeometry, seed: number, pieces: number): THREE.InstancedBufferGeometry {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', piece.getAttribute('position'));
  geometry.setAttribute('normal', piece.getAttribute('normal'));
  const random = seededSequence(seed);
  for (const name of ['aSeed', 'aMore']) {
    geometry.setAttribute(name, new THREE.InstancedBufferAttribute(Float32Array.from({ length: pieces * 4 }, random), 4));
  }
  geometry.instanceCount = pieces;
  return geometry;
}

/** A clod: a lump of twenty flat faces, squashed so no two tumble alike. */
const CLODS = burstGeometry(new THREE.IcosahedronGeometry(0.5).scale(1, 0.72, 0.85), 7, 110);
/** A petal: two faces folded along its middle. */
const PETALS = burstGeometry(
  (() => {
    const petal = new THREE.BufferGeometry();
    const corners = [0, 0, -0.5, -0.32, 0.12, 0, 0, 0, 0.5, 0, 0, -0.5, 0, 0, 0.5, 0.32, 0.12, 0];
    petal.setAttribute('position', new THREE.Float32BufferAttribute(corners, 3));
    petal.computeVertexNormals();
    return petal;
  })(),
  19,
  260,
);

type BurstMesh = THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial> & { burst: Burst };

function burstMesh(geometry: THREE.InstancedBufferGeometry, burst: Burst): BurstMesh {
  const material = copyOf(BURST_MATERIAL);
  uniformOf<THREE.Vector2>(material, 'uRing').set(burst.from, burst.to);
  uniformOf<THREE.Vector4>(material, 'uFly').set(burst.speed, burst.up, burst.drag, burst.pull);
  uniformOf<THREE.Vector3>(material, 'uFrom').copy(shown(burst.colors[0]));
  uniformOf<THREE.Vector3>(material, 'uTo').copy(shown(burst.colors[1]));
  uniformOf<THREE.Vector3>(material, 'uGlow').copy(shown(burst.glow));
  set(material, { uSize: burst.size, uSway: burst.sway, uSinks: burst.sinks });
  const mesh = Object.assign(new THREE.Mesh(geometry, material), { burst });
  mesh.renderOrder = 5;
  mesh.frustumCulled = false;
  return mesh;
}

/** Shows a burst `struck` seconds after it went off, or hides it before, once it is gone, and while the look holds still. */
function fly(mesh: BurstMesh, { struck, still }: Moment): void {
  const { fades, gone, cools } = mesh.burst;
  mesh.visible = !still && struck !== undefined && struck < gone;
  if (mesh.visible) set(mesh.material, { uT: struck!, uAlpha: 1 - smoothstep(struck!, fades, gone), uCooled: clamp(struck! / cools, 0, 1) });
}

// High Noon.

/**
 * High Noon, in meters and seconds: the light is taken off the ground as far as `reach`, the shaft
 * narrows from the circle's edge to `focus` as it gathers, and as it strikes a pillar as wide as the circle
 * stands `pillarSeconds`. The burn it leaves fades from `burnFades` until `burnGone`.
 */
export const NOON = {
  radius: TELEGRAPHS.noon.area.radius,
  reach: 19,
  height: 30,
  focus: 1.1,
  dark: 0.62,
  pillarSeconds: 0.75,
  shockSeconds: 0.7,
  burnFades: 3,
  burnGone: 6,
} as const;
const NOON_COLORS = { gold: shown(0xffc861), white: shown(0xfff8e2), ember: shown(0xff8a2e) };

const NOON_GROUND = new THREE.ShaderMaterial({
  ...COVER_AND_LIGHT,
  uniforms: {
    uNoiseLattice: { value: null },
    uReach: { value: NOON.reach },
    uRadius: { value: NOON.radius },
    uGather: { value: 0 },
    uFocus: { value: NOON.radius },
    uT: { value: 0 },
    uStruck: { value: -1 },
    uDark: { value: 0 },
    uFlash: { value: 0 },
    uShock: { value: 0 },
    uBurn: { value: 0 },
    uHeat: { value: 0 },
    /** The sea's line under the middle: its z less the middle's, and how much it falls a meter east. */
    uShore: { value: new THREE.Vector2(1e6, 0) },
  },
  vertexShader: GROUND_VERTEX,
  fragmentShader: /* glsl */ `
    ${NOISE_GLSL}
    uniform float uReach, uRadius, uGather, uFocus, uT, uStruck, uDark, uFlash, uShock, uBurn, uHeat; uniform vec2 uShore;
    varying vec2 vAt; varying vec2 vWorld;
    void main() {
      float d = length(vAt), beyond = d - uRadius;
      float turn = atan(vAt.x, vAt.y) / 6.2831853 + 0.5;
      float outside = smoothstep(0.0, 0.35, beyond), inside = 1.0 - smoothstep(-0.25, 0.0, beyond);
      vec3 light = vec3(0.0); float cover = 0.0;
      // The light goes off everything round the circle, streaming into it.
      float left = 1.0 - smoothstep(uRadius + 3.0, uReach, d);
      cover = uDark * outside * left;
      vec3 under = vec3(0.10, 0.05, 0.13) * cover;
      if (uGather > 0.0 && beyond > 0.0 && beyond < 8.0) {
        float stream = aroundNoise(turn, 90.0, 0.0, d * 0.45 + uT * 2.6) * aroundNoise(turn, 23.0, 7.0, d * 0.2 + uT * 1.3);
        light += vec3(1.0, 0.72, 0.3) * smoothstep(0.42, 0.75, stream) * 0.7 * uGather * outside * (1.0 - smoothstep(1.0, 8.0, beyond));
      }
      // It gathers in the middle, whiter as it draws together.
      float lens = exp(-1.3 * d * d / (uFocus * uFocus));
      light += mix(vec3(1.0, 0.66, 0.22), vec3(1.0, 0.95, 0.8), uGather * lens) * lens * uGather * (0.35 + 0.65 * uGather) * inside;
      // Nothing of the burn shows through the first of the flash.
      if (uBurn > 0.0 && uFlash < 0.95 && d < uRadius * 1.21) {
        float rag = aroundNoise(turn, 60.0, 0.0, 3.0), dry = 1.0 - smoothstep(-0.5, 0.4, vAt.y - uShore.x - uShore.y * vAt.x + 0.9 * (groundNoise(vWorld * 0.9) - 0.5));
        // Sand burnt black, blown outward past the rim in streaks, its cracks still running with heat.
        float edge = uRadius * (0.86 + 0.34 * rag * rag);
        float burnt = (1.0 - smoothstep(edge - 1.7, edge, d)) * uBurn;
        float soot = groundNoise(vWorld * 1.7) * 0.6 + groundNoise(vWorld * 4.3) * 0.4;
        float black = burnt * dry * (0.62 + 0.3 * soot);
        under = mix(under, vec3(0.11, 0.075, 0.07), black); cover = max(cover, black);
        float vein = abs(groundNoise(vWorld * 1.15 + 0.5 * groundNoise(vWorld * 2.6)) - 0.5) + abs(groundNoise(vWorld * 2.3 + 40.0) - 0.5) * 0.35;
        float crack = 1.0 - smoothstep(0.015, 0.085, vein);
        float molten = (1.0 - smoothstep(0.0, uRadius * 0.62, d + 1.6 * (soot - 0.5)));
        light += vec3(1.0, 0.42, 0.08) * uHeat * burnt * dry * max(crack * (0.4 + 0.6 * uHeat), 0.85 * molten * uHeat * uHeat);
        light += vec3(1.0, 0.85, 0.5) * uHeat * uHeat * uHeat * crack * burnt * dry;
        // Where it struck the sea, the water boils: white all through at first, then in torn threads of foam.
        float churn = abs(groundNoise(vWorld * 1.3 + vec2(0.0, uT * 0.9)) - 0.5) + 0.5 * abs(groundNoise(vWorld * 3.1 - vec2(uT * 1.1, 0.0)) - 0.5);
        float boil = (1.0 - smoothstep(0.02, 0.05 + 0.4 * uHeat * uHeat, churn)) * burnt * (1.0 - dry) * uHeat;
        under = mix(under, vec3(0.93, 0.98, 0.96), 0.85 * boil); cover = max(cover, 0.85 * boil);
      }
      if (uStruck >= 0.0) {
        // The shock runs out over the sand, a wall of thrown dust behind a bright front.
        float front = uRadius + (uReach - uRadius) * uShock, behind = front - d;
        float wall = smoothstep(0.0, 0.3, behind) * (1.0 - smoothstep(0.3, 3.4, behind)) * (1.0 - uShock) * step(0.0001, uShock);
        if (wall > 0.0) light += vec3(1.0, 0.86, 0.58) * wall * (0.45 + 0.75 * aroundNoise(turn, 70.0, 0.0, d * 0.9));
        light += uFlash * mix(vec3(1.0, 0.8, 0.45) * 0.85 * exp(-max(beyond, 0.0) / 6.0) * left, vec3(1.0, 0.98, 0.92) * 1.15, inside);
      }
      gl_FragColor = vec4(under + light, cover);
    }`,
});

/** High Noon: what lies on the ground, the shaft with the pillar round it, and the sand it throws. */
export class NoonLook extends DeadlyLook {
  private readonly ground = groundMesh(copyOf(NOON_GROUND));
  private readonly shaft = column(4);
  private readonly pillar = column(4);
  private readonly sand = burstMesh(CLODS, {
    from: 1.5,
    to: NOON.radius,
    speed: 7,
    up: 9,
    drag: 0.9,
    pull: 17,
    size: 0.36,
    sway: 0,
    sinks: 0.7,
    fades: 1.6,
    gone: 2.2,
    colors: [0x6b4a33, 0x33221b],
    glow: 0x5c2404,
    cools: 1,
  });
  private readonly tone = new THREE.Vector3();

  constructor() {
    super();
    this.add(this.ground, this.shaft, this.pillar, this.sand);
    for (const { material } of [this.shaft, this.pillar]) set(material, { uStreaks: 1, uFade: 0.8, uFall: 14 });
  }

  lay({ x, z, groundAt }: Lay, lift: number): void {
    this.position.set(x, groundAt({ x, z }) + lift, z);
    this.shoreAt(undefined);
  }

  /** Where the sea's line runs past, as its z less the middle's and how far it falls a meter east, or `undefined` where there is none: sand burns and water boils. */
  shoreAt(line: { z: number; slope: number } | undefined): void {
    uniformOf<THREE.Vector2>(this.ground.material, 'uShore').set(line?.z ?? 1e6, line?.slope ?? 0);
  }

  draw({ gathered, seconds, struck, still }: Moment): boolean {
    const t = still ? 0 : seconds;
    if (struck === undefined) {
      const drawn = still ? 0.8 : easeOut(gathered);
      const focus = lerp(NOON.radius * 0.95, NOON.focus, drawn);
      const dark = smoothstep(gathered, 0, 0.85);
      set(this.ground.material, {
        uReach: NOON.reach,
        uGather: gathered,
        uFocus: focus * 1.15,
        uT: t,
        uStruck: -1,
        uDark: NOON.dark * dark,
        uFlash: 0,
        uShock: 0,
      });
      this.tone.lerpVectors(NOON_COLORS.gold, NOON_COLORS.white, gathered * gathered);
      // The air in the shaft shimmers as it heats.
      const shimmer = still ? 1 : 1 + 0.09 * gathered * (Math.sin(seconds * 31) + Math.sin(seconds * 47));
      const light = (0.16 + 0.84 * gathered ** 1.5) * smoothstep(gathered, 0, 0.12) * shimmer;
      shine(this.shaft, { radius: focus * shimmer, height: NOON.height, color: this.tone, uFar: light, uNear: light * 0.32, uT: t });
      shine(this.pillar, { radius: NOON.radius, height: NOON.height, color: NOON_COLORS.gold, uFar: 0.2 * gathered, uNear: 0, uT: t });
      for (const { material } of [this.shaft, this.pillar]) set(material, { uFoot: 1 });
      this.sand.visible = false;
      return true;
    }
    if (struck >= NOON.burnGone) return false;
    const flash = still ? 0 : (1 - smoothstep(struck, 0.07, NOON.pillarSeconds)) ** 1.5;
    const shock = still ? 0 : easeOut(clamp(struck / NOON.shockSeconds, 0, 1));
    set(this.ground.material, {
      uReach: struck < NOON.shockSeconds && !still ? NOON.reach : NOON.radius * 1.35,
      uGather: 0,
      uT: t,
      uStruck: struck,
      uDark: 0,
      uFlash: flash,
      uShock: shock < 1 ? shock : 0,
      uBurn: (still ? smoothstep(struck, 0, 0.4) : 1) * (1 - smoothstep(struck, NOON.burnFades, NOON.burnGone)),
      uHeat: Math.exp(-0.75 * struck) * (still ? smoothstep(struck, 0, 0.4) : 1),
    });
    set(this.pillar.material, { uFoot: 0 });
    // The pillar slams down as wide as the circle and burns away toward its middle.
    const width = NOON.radius * (1 - 0.75 * easeOut(clamp((struck - 0.12) / NOON.pillarSeconds, 0, 1)));
    this.tone.lerpVectors(NOON_COLORS.ember, NOON_COLORS.white, clamp(flash * 1.4, 0, 1));
    shine(this.pillar, { radius: width, height: NOON.height, color: this.tone, uFar: 1.7 * flash, uNear: 0.14 * flash, uT: t });
    this.shaft.visible = false;
    fly(this.sand, { gathered, seconds, struck, still });
    return true;
  }
}

// Bloom.

/**
 * Bloom, in meters and seconds: `flowers` buds push up over the ring between its safe `heart` and its
 * `radius`. As it strikes they burst open within `opens`, thorns `thorn` tall shooting up among them for
 * `thornSeconds`, and wither from `withers` until they are `gone`.
 */
export const BLOOM = {
  heart: TELEGRAPHS.bloom.area.innerRadius,
  radius: TELEGRAPHS.bloom.area.radius,
  flowers: 640,
  opens: 0.1,
  thorn: 1.6,
  thornSeconds: 0.75,
  withers: 0.8,
  gone: 1.9,
} as const;
/** A green close to the one that marks a bud a dreamer tends, which says to stand here. */
const HEART_COLOR = shown(0x7dff9f);

const BLOOM_GROUND = new THREE.ShaderMaterial({
  ...COVER_AND_LIGHT,
  uniforms: {
    uNoiseLattice: { value: null },
    uReach: { value: BLOOM.radius * 1.6 },
    uGather: { value: 0 },
    uStruck: { value: -1 },
    uFlash: { value: 0 },
    uShock: { value: 0 },
    uHeart: { value: 0 },
    uT: { value: 0 },
  },
  vertexShader: GROUND_VERTEX,
  fragmentShader: /* glsl */ `
    ${NOISE_GLSL}
    uniform float uGather, uStruck, uFlash, uShock, uHeart, uT; varying vec2 vAt; varying vec2 vWorld;
    void main() {
      float d = length(vAt), turn = atan(vAt.x, vAt.y) / 6.2831853 + 0.5;
      float ring = smoothstep(${BLOOM.heart.toFixed(2)}, ${(BLOOM.heart + 0.3).toFixed(2)}, d) * (1.0 - smoothstep(${(BLOOM.radius - 0.3).toFixed(2)}, ${BLOOM.radius.toFixed(2)}, d));
      // Roots close in through the ring as far as the red has filled, and the ground over them goes dark.
      float reached = smoothstep(0.0, 0.4, d - mix(${BLOOM.radius.toFixed(2)}, ${BLOOM.heart.toFixed(2)}, uGather));
      float root = 1.0 - smoothstep(0.03, 0.11, abs(aroundNoise(turn, 62.0, 1.4 * groundNoise(vAt * 0.8), d * 0.55) - 0.5));
      // All of the ring dims at once, so only its heart stays in the light.
      float cover = ring * max(0.26 * min(1.0, uGather * 7.0), reached * (0.34 * uGather + 0.4 * root * uGather));
      vec3 color = vec3(0.12, 0.04, 0.09) * cover;
      color += vec3(1.0, 0.16, 0.36) * root * ring * reached * uGather * uGather * 0.55;
      float share = clamp((d - ${BLOOM.heart.toFixed(2)}) / ${(BLOOM.radius - BLOOM.heart).toFixed(2)}, 0.0, 1.0);
      if (uStruck >= 0.0) {
        float front = ${BLOOM.radius.toFixed(2)} * (1.0 + 0.55 * uShock), behind = front - d;
        color += vec3(1.0, 0.45, 0.62) * smoothstep(0.0, 0.2, behind) * (1.0 - smoothstep(0.2, 1.3, behind)) * (1.0 - uShock) * step(0.0001, uShock) * step(${BLOOM.heart.toFixed(2)}, d);
        color += vec3(1.0, 0.5, 0.62) * uFlash * ring * (1.1 - 0.5 * share);
      }
      color += vec3(0.62, 1.0, 0.68) * 0.3 * uHeart * (1.0 - smoothstep(${(BLOOM.heart - 0.5).toFixed(2)}, ${BLOOM.heart.toFixed(2)}, d));
      gl_FragColor = vec4(color, cover);
    }`,
});

const FLOWER_PETALS = 7;

/**
 * One flower of the ring, its parts told apart by `aPart`: 0 its stem, 1 a petal, whose place across, along,
 * and lifted off it is `position` and whose way out is `aTurn`, 2 its heart, and 3 the thorn beside it.
 */
const FLOWER_GEOMETRY = (() => {
  const positions: number[] = [];
  const parts: number[] = [];
  const turns: number[] = [];
  const shades: number[] = [];
  const face = (part: number, turn: number, shade: number, ...corners: (readonly [number, number, number])[]): void => {
    for (const corner of corners) {
      positions.push(...corner);
      parts.push(part);
      turns.push(turn);
      shades.push(shade);
    }
  };
  for (let petal = 0; petal < FLOWER_PETALS; petal += 1) {
    const turn = (petal / FLOWER_PETALS) * Math.PI * 2;
    const [foot, left, right, ridge, tip, tipLeft, tipRight] = [
      [0, 0.02, 0],
      [-0.27, 0.55, 0.09],
      [0.27, 0.55, 0.09],
      [0, 0.5, 0],
      [0, 1, 0.02],
      [-0.17, 0.9, 0.06],
      [0.17, 0.9, 0.06],
    ] as const;
    face(1, turn, 0.72, foot, left, ridge);
    face(1, turn, 0.88, foot, ridge, right);
    face(1, turn, 0.86, ridge, left, tipLeft);
    face(1, turn, 0.94, ridge, tipLeft, tip);
    face(1, turn, 1.08, ridge, tip, tipRight);
    face(1, turn, 1, ridge, tipRight, right);
  }
  for (let side = 0; side < 5; side += 1) {
    const at = (corner: number): [number, number, number] => [Math.sin((corner / 5) * Math.PI * 2), 0, Math.cos((corner / 5) * Math.PI * 2)];
    face(2, 0, 0.8 + 0.09 * side, at(side), at(side + 1), [0, 1, 0]);
  }
  for (let side = 0; side < 3; side += 1) {
    const at = (corner: number, y: number, wide: number, lean: number): [number, number, number] => [
      wide * Math.sin((corner / 3) * Math.PI * 2) + lean,
      y,
      wide * Math.cos((corner / 3) * Math.PI * 2),
    ];
    face(0, 0, 0.7 + 0.15 * side, at(side, 0, 1, 0), at(side + 1, 0, 1, 0), at(side, 1, 0.7, 0));
    face(0, 0, 0.7 + 0.15 * side, at(side + 1, 0, 1, 0), at(side + 1, 1, 0.7, 0), at(side, 1, 0.7, 0));
    face(3, 0, 0.6 + 0.22 * side, at(side, 0, 0.09, 0), at(side + 1, 0, 0.09, 0), at(side, 0.55, 0.06, 0.05));
    face(3, 0, 0.6 + 0.22 * side, at(side + 1, 0, 0.09, 0), at(side + 1, 0.55, 0.06, 0.05), at(side, 0.55, 0.06, 0.05));
    face(3, 0, 0.75 + 0.22 * side, at(side, 0.55, 0.06, 0.05), at(side + 1, 0.55, 0.06, 0.05), [0.2, 1, 0]);
  }
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('aPart', new THREE.Float32BufferAttribute(parts, 1));
  geometry.setAttribute('aTurn', new THREE.Float32BufferAttribute(turns, 1));
  geometry.setAttribute('aShade', new THREE.Float32BufferAttribute(shades, 1));
  return geometry;
})();

/** Where the ring's flowers stand from its middle, spread evenly over it by the golden angle, and three numbers of each one's own. */
const FLOWER_SPOTS = (() => {
  const random = seededSequence(23);
  return Array.from({ length: BLOOM.flowers }, (_, index) => {
    const away = Math.sqrt(lerp((BLOOM.heart + 0.45) ** 2, (BLOOM.radius - 0.15) ** 2, (index + 0.5) / BLOOM.flowers));
    const turn = index * 2.39996 + (random() - 0.5) * 0.25;
    return { x: Math.sin(turn) * away, z: Math.cos(turn) * away, away, own: [random(), random(), random()] as const };
  });
})();

/** How many dreamers the flowers keep low round, and where a clearing for no one lies. */
const CLEARINGS = 8;
const NOWHERE = 1e4;

const FLOWER_MATERIAL = new THREE.ShaderMaterial({
  transparent: true,
  toneMapped: false,
  side: THREE.DoubleSide,
  forceSinglePass: true,
  uniforms: {
    uGather: { value: 0 },
    uT: { value: 0 },
    uOpen: { value: 0 },
    uThorn: { value: 0 },
    uSink: { value: 0 },
    uAlpha: { value: 1 },
    uGlow: { value: 0 },
    uClear: { value: Array.from({ length: CLEARINGS }, () => new THREE.Vector2(NOWHERE, NOWHERE)) },
  },
  vertexShader: /* glsl */ `
    uniform vec2 uClear[${CLEARINGS}];
    attribute float aPart, aTurn, aShade; attribute vec4 aSpot; attribute vec3 aOwn;
    uniform float uGather, uT, uOpen, uThorn, uSink, uGlow; varying vec3 vColor;
    void main() {
      // It stays low by a dreamer, over more ground on the camera's side, where it would stand before them.
      float kept = 1.0;
      for (int index = 0; index < ${CLEARINGS}; index += 1) {
        vec2 off = aSpot.xz - uClear[index];
        float before = smoothstep(-0.2, 0.5, dot(off, vec2(${TOWARD_CAMERA.x.toFixed(4)}, ${TOWARD_CAMERA.z.toFixed(4)})));
        kept = min(kept, smoothstep(0.35, mix(0.9, 1.7, before), length(off)));
      }
      kept = mix(0.12, 1.0, kept);
      float share = (aSpot.w - ${BLOOM.heart.toFixed(2)}) / ${(BLOOM.radius - BLOOM.heart).toFixed(2)};
      // A bud breaks the ground as the red fills past it, and swells from there on, trembling as the burst nears.
      float risen = clamp((uGather - (1.0 - share) * 0.82) / 0.3, 0.0, 1.0);
      float swollen = risen * (0.45 + 0.55 * uGather);
      float open = clamp(uOpen * 1.5 - share * 0.5, 0.0, 1.0), burst = open * (2.0 - open);
      // It springs past its full spread and settles.
      float spring = burst + 0.22 * sin(burst * 3.1416) ;
      float size = mix(0.42 * swollen * kept, (0.44 + 0.3 * aOwn.x) * kept * spring, step(0.0001, uOpen));
      size *= 1.0 - uSink;
      float stem = mix(0.10 * swollen, 0.12 + 0.2 * aOwn.y, burst) * kept * (1.0 - uSink);
      float yaw = aOwn.z * 6.2831853;
      vec3 p;
      vec3 color;
      vec3 petal = aOwn.x < 0.5 ? vec3(0.95, 0.15, 0.32) : aOwn.x < 0.8 ? vec3(1.0, 0.36, 0.14) : vec3(0.86, 0.14, 0.55);
      vec3 rim = aOwn.x < 0.5 ? vec3(1.0, 0.56, 0.68) : aOwn.x < 0.8 ? vec3(1.0, 0.78, 0.30) : vec3(1.0, 0.62, 0.86);
      if (aPart < 0.5) {
        p = vec3(position.x * 0.035, position.y * stem, position.z * 0.035);
        color = vec3(0.16, 0.36, 0.18);
      } else if (aPart < 1.5) {
        float spread = mix(0.10 + 0.12 * swollen, 1.38, burst);
        vec3 out_ = vec3(sin(aTurn), 0.0, cos(aTurn)), across = vec3(cos(aTurn), 0.0, -sin(aTurn)), up = vec3(0.0, 1.0, 0.0);
        vec3 along = up * cos(spread) + out_ * sin(spread), over = up * sin(spread) - out_ * cos(spread);
        // A closed petal bows out in its middle, so the bud is round.
        float bow = (1.0 - burst) * 0.26 * sin(position.y * 3.1416);
        p = across * position.x * mix(1.5, 1.0, burst) * size + along * position.y * size + over * (position.z - bow) * size;
        p.y += stem;
        color = mix(petal, rim, smoothstep(0.35, 1.0, position.y));
      } else if (aPart < 2.5) {
        p = vec3(position.x * 0.17, position.y * 0.16, position.z * 0.17) * size * burst;
        p.y += stem;
        color = vec3(1.0, 0.80, 0.22);
      } else {
        float tall = uThorn * risen * mix(0.35, 1.0, kept) * ${BLOOM.thorn.toFixed(2)} * (0.45 + 0.75 * aOwn.y);
        p = vec3(position.x * 1.5 * min(1.0, uThorn * 3.0), position.y * tall, position.z * 1.5 * min(1.0, uThorn * 3.0));
        p.x += 0.22;
        color = mix(vec3(0.16, 0.07, 0.13), vec3(1.0, 0.2, 0.32), smoothstep(0.35, 1.0, position.y));
      }
      p.xz = mat2(cos(yaw), -sin(yaw), sin(yaw), cos(yaw)) * p.xz;
      float tremble = smoothstep(0.7, 1.0, uGather) * (1.0 - step(0.0001, uOpen));
      p.xz += tremble * 0.035 * vec2(sin(uT * 41.0 + aOwn.x * 40.0), cos(uT * 37.0 + aOwn.y * 40.0)) * p.y * 6.0;
      vColor = color * aShade + vec3(1.0, 0.55, 0.6) * uGlow * (aPart > 2.5 ? 0.0 : 0.45);
      gl_Position = projectionMatrix * modelViewMatrix * vec4(p + aSpot.xyz, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    uniform float uAlpha; varying vec3 vColor;
    void main() { gl_FragColor = vec4(min(vColor, 1.0), uAlpha); }`,
});

/** Bloom: the ring's ground, the curtain round its heart, its flowers, and the petals they throw. */
export class BloomLook extends DeadlyLook {
  private readonly ground = groundMesh(copyOf(BLOOM_GROUND));
  private readonly heart = column(4);
  private readonly spots = new THREE.InstancedBufferAttribute(new Float32Array(BLOOM.flowers * 4), 4);
  private readonly flowers: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private readonly petals = burstMesh(PETALS, {
    from: BLOOM.heart + 0.4,
    to: BLOOM.radius,
    speed: 4.5,
    up: 9.5,
    drag: 2.4,
    pull: 3.6,
    size: 0.3,
    sway: 0.35,
    sinks: 0,
    fades: 1.6,
    gone: 2.6,
    colors: [0xf2305a, 0xffb3c4],
    glow: 0x000000,
    cools: 1,
  });

  constructor() {
    super();
    const geometry = FLOWER_GEOMETRY.clone();
    geometry.setAttribute('aSpot', this.spots);
    geometry.setAttribute('aOwn', new THREE.InstancedBufferAttribute(Float32Array.from(FLOWER_SPOTS.flatMap(({ own }) => own)), 3));
    geometry.instanceCount = BLOOM.flowers;
    this.flowers = new THREE.Mesh(geometry, copyOf(FLOWER_MATERIAL));
    // A copy of a material shares the vectors in its lists.
    this.flowers.material.uniforms['uClear'] = { value: Array.from({ length: CLEARINGS }, () => new THREE.Vector2(NOWHERE, NOWHERE)) };
    this.flowers.renderOrder = 4;
    this.flowers.frustumCulled = false;
    set(this.heart.material, { uSoft: 0, uFade: 0, uCover: 0.8 });
    this.add(this.ground, this.heart, this.flowers, this.petals);
  }

  lay({ x, z, groundAt, onFloor }: Lay, lift: number): void {
    const middle = groundAt({ x, z });
    this.position.set(x, middle + lift, z);
    let laid = 0;
    for (const spot of FLOWER_SPOTS) {
      const at = { x: x + spot.x, z: z + spot.z };
      // One off the floor is laid far under the ground, out of sight.
      this.spots.setXYZW(laid, spot.x, onFloor(at) ? groundAt(at) - middle - lift : -100, spot.z, spot.away);
      laid += 1;
    }
    this.spots.needsUpdate = true;
  }

  /** Keeps the flowers round each of `bodies` low, so a dreamer standing among them still shows: the first `CLEARINGS` of them. */
  clearRound(bodies: Iterable<Point>): void {
    const clearings = uniformOf<THREE.Vector2[]>(this.flowers.material, 'uClear');
    const points = [...bodies];
    for (const [index, clearing] of clearings.entries()) {
      const at = points[index];
      if (at === undefined) clearing.set(NOWHERE, NOWHERE);
      else clearing.set(at.x - this.position.x, at.z - this.position.z);
    }
  }

  draw({ gathered, seconds, struck, still }: Moment): boolean {
    const t = still ? 0 : seconds;
    if (struck !== undefined && struck >= Math.max(BLOOM.gone, this.petals.burst.gone)) return false;
    const heart = struck === undefined ? smoothstep(gathered, 0, 0.15) : 1 - smoothstep(struck, 0.3, 1);
    const shock = struck === undefined || still || struck > 0.6 ? 0 : easeOut(struck / 0.6);
    const flash = struck === undefined || still ? 0 : (1 - smoothstep(struck, 0.02, 0.3)) ** 1.5;
    set(this.ground.material, {
      uGather: struck === undefined ? gathered : 1 - smoothstep(struck, 0.4, BLOOM.gone),
      uStruck: struck ?? -1,
      uFlash: 0.8 * flash,
      uReach: BLOOM.radius * (1 + 0.56 * shock),
      uShock: shock,
      uHeart: heart,
      uT: t,
    });
    const breath = still ? 1 : 0.88 + 0.12 * Math.sin(seconds * 5);
    shine(this.heart, { radius: BLOOM.heart - 0.06, height: 1.9, color: HEART_COLOR, uFar: 0.95 * heart * breath, uNear: 0.6 * heart * breath, uT: t });
    const whole = struck !== undefined && struck < BLOOM.gone;
    this.flowers.visible = struck === undefined || whole;
    set(this.flowers.material, {
      uGather: struck === undefined ? gathered : 1,
      uT: t,
      uOpen: struck === undefined ? 0 : still ? 1 : clamp(struck / BLOOM.opens, 0.05, 1),
      // The thorns' tips break the ground as the burst nears.
      uThorn: still
        ? 0
        : struck === undefined
          ? 0.16 * smoothstep(gathered, 0.6, 1)
          : Math.max(0.16, easeOut(clamp(struck / 0.07, 0, 1))) * (1 - smoothstep(struck, 0.3, BLOOM.thornSeconds)),
      uSink: struck === undefined || still ? 0 : smoothstep(struck, BLOOM.withers, BLOOM.gone),
      uAlpha: struck === undefined ? 1 : 1 - smoothstep(struck, still ? 0.4 : BLOOM.withers + 0.5, BLOOM.gone),
      uGlow: struck === undefined ? 0.35 * smoothstep(gathered, 0.6, 1) * (still ? 1 : 0.6 + 0.4 * Math.sin(seconds * 18)) : flash,
    });
    fly(this.petals, { gathered, seconds, struck, still });
    return true;
  }
}

// The wail.

/**
 * The wail, in meters and seconds: `dead` of the dead are drawn in toward the Necromancer, and as he
 * cries out they are torn away from him to `flung` over `flies`, the floor going black for `black`. The
 * frost left fades from `frostFades` until `frostGone`.
 */
export const WAIL = { radius: TELEGRAPHS.wail.area.radius, dead: 13, flung: 4.9, flies: 0.85, black: 0.09, frostFades: 1.6, frostGone: 3.6 } as const;

const WAIL_GROUND = new THREE.ShaderMaterial({
  ...COVER_AND_LIGHT,
  uniforms: {
    uNoiseLattice: { value: null },
    uReach: { value: WAIL.flung * 1.15 },
    uFloor: { value: EVERYWHERE },
    uGather: { value: 0 },
    uT: { value: 0 },
    uStruck: { value: -1 },
    uBlack: { value: 0 },
    uCry: { value: 0 },
    uFrost: { value: 0 },
  },
  vertexShader: GROUND_VERTEX,
  fragmentShader: /* glsl */ `
    ${NOISE_GLSL}
    ${KEEP_TO_FLOOR_GLSL}
    uniform float uGather, uT, uStruck, uBlack, uCry, uFrost; varying vec2 vAt; varying vec2 vWorld;
    void main() {
      keepToFloor(vWorld);
      const float R = ${WAIL.radius.toFixed(2)};
      float d = length(vAt), turn = atan(vAt.x, vAt.y) / 6.2831853 + 0.5, inside = 1.0 - smoothstep(-0.15, 0.0, d - R);
      vec3 color = vec3(0.0); float cover = 0.0;
      if (uStruck < 0.0) {
        // The dark comes in from the rim in arms that wind toward him, a cold breath drawn along them.
        float wind = 2.6 * log(d + 0.4);
        float arms = aroundNoise(turn, 24.0, wind, d * 0.7 + uT * 2.2) * 0.65 + 0.35 * aroundNoise(turn, 48.0, 2.0 * wind + 9.0, d * 1.5 + uT * 3.6);
        cover = inside * clamp(uGather * 1.05 - 0.25 + 0.75 * (arms - 0.35) * uGather, 0.0, 0.86);
        color = vec3(0.02, 0.05, 0.07) * cover;
        float breath = smoothstep(0.6, 0.72, aroundNoise(turn, 72.0, 3.0 * wind, d * 0.5 + uT * 3.0) * 0.6 + arms * 0.4) * uGather * inside;
        color += vec3(0.55, 1.0, 0.82) * breath * (0.3 + 0.35 * uGather);
      } else {
        float jag = 0.5 * (aroundNoise(turn, 96.0, 0.0, 5.0) - 0.5) + 0.35 * (aroundNoise(turn, 210.0, 0.0, 15.0) - 0.5);
        // The cry goes out in jagged rings, one hard behind the other, over a floor gone black.
        cover = 0.93 * uBlack * (1.0 - smoothstep(-0.2, 0.3, d - R + jag));
        color = vec3(0.01, 0.02, 0.03) * cover;
        float front = ${(WAIL.flung * 1.1).toFixed(2)} * uCry;
        float loud = (1.0 - uCry) * step(0.0001, uCry);
        for (int ring = 0; ring < 4; ring += 1) {
          float at = front - float(ring) * 0.95, near = abs(d + jag * 1.3 - at);
          color += vec3(0.72, 1.0, 0.88) * step(0.2, at) * loud * (1.0 - 0.2 * float(ring)) * (1.0 - smoothstep(0.03, 0.24, near));
        }
        // Frost in needles from where he stands, thinning toward the rim.
        float needle = aroundNoise(turn, 130.0, 0.0, d * 0.35 + 2.0), rime = groundNoise(vWorld * 3.1) * 0.5 + groundNoise(vWorld * 7.3) * 0.5;
        float reach = R * (0.72 + 0.36 * needle);
        float frost = uFrost * (1.0 - smoothstep(reach - 1.1, reach, d)) * (0.3 + 0.5 * smoothstep(0.35, 0.75, rime) + 0.35 * smoothstep(0.55, 0.8, needle));
        color = mix(color, vec3(0.74, 0.92, 0.95), min(frost, 0.85)); cover = max(cover, min(frost, 0.85));
      }
      gl_FragColor = vec4(color, cover);
    }`,
});

/**
 * One of the dead: a train, a strip of quads whose `uv` runs across it from -1 to 1 and back along it from
 * 0 to 1, then a skull over it, a quad whose `uv` runs from -1 to 1 both ways, with `aSkull` telling which.
 */
const DEAD_GEOMETRY = (() => {
  const rows = 7;
  const corners: number[] = [];
  const skull: number[] = [];
  const indices: number[] = [];
  for (let row = 0; row <= rows; row += 1) {
    for (const side of [-1, 1]) corners.push(side, row / rows);
    skull.push(0, 0);
    if (row === rows) continue;
    const at = row * 2;
    indices.push(at, at + 2, at + 1, at + 1, at + 2, at + 3);
  }
  const face = skull.length;
  corners.push(-1, -1, 1, -1, -1, 1, 1, 1);
  skull.push(1, 1, 1, 1);
  indices.push(face, face + 1, face + 2, face + 2, face + 1, face + 3);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(skull.length * 3), 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(corners, 2));
  geometry.setAttribute('aSkull', new THREE.Float32BufferAttribute(skull, 1));
  geometry.setIndex(indices);
  const random = seededSequence(230);
  const own = Array.from({ length: WAIL.dead }, (_, index) => [(index + 0.35 * random()) / WAIL.dead, random(), random(), random()]);
  geometry.setAttribute('aOwn', new THREE.InstancedBufferAttribute(Float32Array.from(own.flat()), 4));
  geometry.instanceCount = WAIL.dead;
  return geometry;
})();

const DEAD_MATERIAL = new THREE.ShaderMaterial({
  ...COVER_AND_LIGHT,
  side: THREE.DoubleSide,
  forceSinglePass: true,
  uniforms: { uGather: { value: 0 }, uT: { value: 0 }, uStruck: { value: -1 }, uCry: { value: 0 }, uAlpha: { value: 0 } },
  vertexShader: /* glsl */ `
    attribute vec4 aOwn; attribute float aSkull; uniform float uGather, uT, uStruck, uCry, uAlpha;
    varying vec2 vAcross; varying float vSkull; varying float vAlpha; varying float vOwn; varying float vCries;
    void main() {
      float bearing = aOwn.x * 6.2831853;
      vec3 out_ = vec3(sin(bearing), 0.0, cos(bearing));
      float away, high, size, drag;
      vec2 flight = normalize((viewMatrix * vec4(out_, 0.0)).xy + 1e-4);
      if (uStruck < 0.0) {
        // Rising at the rim and drawn in, over and over, lower and fainter toward him.
        float way = fract(uT * (0.34 + 0.2 * aOwn.y) + aOwn.z);
        away = mix(${(WAIL.radius * 0.98).toFixed(2)}, 0.7, way * way);
        high = 0.35 + 0.5 * sin(way * 3.1416) * (0.6 + 0.6 * aOwn.w);
        size = 0.3 + 0.16 * aOwn.y;
        drag = 0.8;
        vAlpha = uAlpha * smoothstep(0.0, 0.25, way) * (1.0 - smoothstep(0.75, 1.0, way));
        flight = -flight;
      } else {
        away = 0.4 + 1.2 * aOwn.y + ${WAIL.flung.toFixed(2)} * (0.65 + 0.35 * aOwn.y) * uCry;
        high = 0.5 + 0.5 * aOwn.z + (0.4 + 0.8 * aOwn.z) * uCry;
        size = 0.5 + (0.75 + 0.5 * aOwn.w) * uCry;
        drag = 2.4 * (1.0 - 0.6 * uCry);
        vAlpha = uAlpha;
      }
      vCries = uStruck < 0.0 ? 0.25 + 0.35 * uGather : 1.0;
      vAcross = uv; vSkull = aSkull; vOwn = aOwn.w;
      vec4 viewed = viewMatrix * vec4((modelMatrix * vec4(out_ * away + vec3(0.0, high, 0.0), 1.0)).xyz, 1.0);
      // The skull stands upright whichever way it flies, its train hanging back along the way.
      vec2 aside = vec2(-flight.y, flight.x);
      viewed.xy += aSkull > 0.5 ? uv * vec2(0.6, 0.85) * size : (aside * uv.x * 0.5 * (1.0 - 0.6 * uv.y) - flight * uv.y * drag * 1.6) * size;
      // Nearer than the floor it leans into.
      viewed.z += 1.4;
      gl_Position = projectionMatrix * viewed;
    }`,
  fragmentShader: /* glsl */ `
    uniform float uT; varying vec2 vAcross; varying float vSkull; varying float vAlpha; varying float vOwn; varying float vCries;
    float oval(vec2 p, vec2 half_) { return length(p / half_) - 1.0; }
    void main() {
      vec2 p = vAcross;
      float shape, hole = 0.0, bright = 0.0;
      if (vSkull > 0.5) {
        // A round crown over a jaw drawn down by the open mouth.
        float jaw = mix(0.64, 0.98, smoothstep(-0.7, 0.25, p.y));
        float crown = length(vec2(p.x / jaw, p.y > 0.3 ? (p.y - 0.3) / 0.68 : (p.y - 0.3) / 1.26));
        shape = 1.0 - smoothstep(0.84, 0.98, crown);
        float eyes = min(oval(p - vec2(-0.42, 0.3), vec2(0.27, 0.2)), oval(p - vec2(0.42, 0.3), vec2(0.27, 0.2)));
        float mouth = oval(p - vec2(0.0, -0.18 - 0.22 * vCries), vec2(0.18 + 0.15 * vCries, 0.08 + 0.36 * vCries));
        hole = 1.0 - smoothstep(-0.18, 0.1, min(eyes, mouth));
        bright = smoothstep(-0.2, 0.7, p.y);
      } else {
        float rag = 0.3 * sin(p.y * 17.0 + vOwn * 20.0 - uT * 16.0) * p.y;
        // Comes in softly, or its straight end would show through the face over it.
        shape = (1.0 - smoothstep(0.5, 0.95, abs(p.x + rag))) * smoothstep(0.0, 0.25, p.y) * (1.0 - smoothstep(0.2, 1.0, p.y)) * 0.75;
      }
      float alpha = shape * vAlpha;
      if (alpha <= 0.004) discard;
      vec3 color = mix(vec3(0.62, 0.97, 0.82), vec3(0.94, 1.0, 0.97), bright);
      color = mix(color, vec3(0.01, 0.05, 0.06), hole);
      gl_FragColor = vec4(color * alpha, alpha * mix(0.8, 1.0, hole));
    }`,
});

/** The wail: the floor round the Necromancer and the dead he cries out. */
export class WailLook extends DeadlyLook {
  private readonly ground = groundMesh(copyOf(WAIL_GROUND));
  private readonly dead = new THREE.Mesh(DEAD_GEOMETRY, copyOf(DEAD_MATERIAL));

  constructor(floor: THREE.IUniform<THREE.Vector4>) {
    super();
    keptToFloor(this.ground, floor);
    this.dead.renderOrder = 6;
    this.dead.frustumCulled = false;
    this.add(this.ground, this.dead);
  }

  lay({ x, z, groundAt }: Lay, lift: number): void {
    this.position.set(x, groundAt({ x, z }) + lift, z);
  }

  draw({ gathered, seconds, struck, still }: Moment): boolean {
    if (struck !== undefined && struck >= WAIL.frostGone) return false;
    const t = still ? 0 : seconds;
    const cry = struck === undefined || still ? 0 : easeOut(clamp(struck / WAIL.flies, 0, 1));
    set(this.ground.material, {
      uReach: cry > 0 && cry < 1 ? WAIL.flung * 1.15 : WAIL.radius * 1.1,
      uGather: gathered,
      uT: t,
      uStruck: struck ?? -1,
      uBlack: struck === undefined || still ? 0 : 1 - smoothstep(struck, WAIL.black, 0.6),
      uCry: cry < 1 ? cry : 0,
      uFrost: struck === undefined ? 0 : smoothstep(struck, 0.05, 0.35) * (1 - smoothstep(struck, WAIL.frostFades, WAIL.frostGone)),
    });
    const wailing = struck === undefined ? 0.15 + 0.6 * gathered : 1 - smoothstep(struck, WAIL.flies * 0.45, WAIL.flies);
    this.dead.visible = !still && wailing > 0;
    if (this.dead.visible) set(this.dead.material, { uGather: gathered, uT: t, uStruck: struck ?? -1, uCry: cry, uAlpha: wailing });
    return true;
  }
}
