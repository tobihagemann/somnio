/**
 * What a boss flings at a dreamer it cannot reach, by its character model: a barbed thorn off Ver's briar,
 * rose, and green at its root, and a shard of Aestas' noon, white-hot within a ragged crown of fire. Each
 * spins as it flies and draws a streak of its color through the air.
 */
import * as THREE from 'three';
import { shown } from './deadlyMoves';

interface FlungShape {
  /** The bone it leaves its boss from. */
  bone: string;
  /** What bursts off whom it strikes, and what their body flashes in. */
  color: number;
  /** From its root to its point, and how wide it is where it is widest, in meters. */
  length: number;
  width: number;
  spinsPerSecond: number;
  /** Its outline from root to point: how far along it, and how wide there, each a share of the whole. */
  outline: readonly (readonly [along: number, wide: number])[];
  /** Its colors from root to point, each reached at its share of the way, written as the screen shows them. */
  colors: readonly [readonly [number, number], readonly [number, number], readonly [number, number], readonly [number, number]];
  /** The streak's darker stroke and the lighter one within it, and how wide it is at the head. */
  streak: { dark: number; light: number; width: number };
  /** How far a crown of fire reaches round its middle, in meters, or 0 for none. */
  crown: number;
}

const FLUNG_SHAPES = {
  ver: {
    bone: 'Lash6',
    color: 0xff3f6c,
    length: 0.8,
    width: 0.19,
    spinsPerSecond: 2.2,
    // The green hip, the bulge it breaks off at, and the long taper.
    outline: [
      [0, 0],
      [0.1, 0.75],
      [0.24, 1],
      [0.6, 0.42],
      [1, 0],
    ],
    colors: [
      [0.08, 0x387533],
      [0.2, 0x800d38],
      [0.5, 0xf73061],
      [0.95, 0xffdbcc],
    ],
    streak: { dark: 0xed245c, light: 0xffc7cc, width: 0.36 },
    crown: 0,
  },
  aestas: {
    bone: 'HandR',
    color: 0xffb02e,
    length: 0.62,
    width: 0.2,
    spinsPerSecond: 1.6,
    // A splinter of the sun, blunt behind and sharp ahead.
    outline: [
      [0, 0],
      [0.22, 0.8],
      [0.42, 1],
      [1, 0],
    ],
    colors: [
      [0.05, 0xc9432a],
      [0.3, 0xff9a1f],
      [0.55, 0xffe27a],
      [0.9, 0xfffbe6],
    ],
    streak: { dark: 0xd84a1c, light: 0xffe9a0, width: 0.4 },
    crown: 0.42,
  },
} as const satisfies Record<string, FlungShape>;
export type FlungKind = keyof typeof FLUNG_SHAPES;

export function isFlungKind(characterModelId: string | undefined): characterModelId is FlungKind {
  return characterModelId !== undefined && Object.hasOwn(FLUNG_SHAPES, characterModelId);
}

export function flungShape(kind: FlungKind): FlungShape {
  return FLUNG_SHAPES[kind];
}

/** How far what is flung trails its streak behind it, in meters. */
const STREAK_METERS = 2.6;
const SIDES = 6;
const STREAK_SAMPLES = 12;
/** What `aPart` tells apart: what is flung, the streak behind it, and the crown round it. */
const PARTS = { body: 0, streak: 1, crown: 2 } as const;

/**
 * What is flung, a spindle along +Y from its root at 0 to its point at 1, whose faces are flat. Then its streak, a
 * band whose `position` runs along it from its tail at 0 to the head at 1 in x and across it from -1 to 1 in y. And
 * the crown, a quad whose `position` runs from -1 to 1 both ways.
 */
function flungGeometry({ outline, crown }: FlungShape): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const parts: number[] = [];
  const corner = (part: number, [x, y, z]: readonly [number, number, number], [nx, nz]: readonly [number, number] = [0, 0]): void => {
    positions.push(x, y, z);
    normals.push(nx, 0, nz);
    parts.push(part);
  };
  if (crown > 0) {
    for (const [x, y] of [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [-1, 1],
      [1, -1],
      [1, 1],
    ] as const)
      corner(PARTS.crown, [x, y, 0]);
  }
  for (let sample = 0; sample < STREAK_SAMPLES - 1; sample += 1) {
    const [from, to] = [sample / (STREAK_SAMPLES - 1), (sample + 1) / (STREAK_SAMPLES - 1)];
    for (const [along, side] of [
      [from, -1],
      [to, -1],
      [from, 1],
      [from, 1],
      [to, -1],
      [to, 1],
    ] as const)
      corner(PARTS.streak, [along, side, 0]);
  }
  for (let ring = 0; ring < outline.length - 1; ring += 1) {
    const [low, high] = [outline[ring]!, outline[ring + 1]!];
    for (let side = 0; side < SIDES; side += 1) {
      const turn = (step: number): number => ((side + step) / SIDES) * Math.PI * 2;
      const at = ([along, wide]: readonly [number, number], step: number): [number, number, number] => [
        Math.sin(turn(step)) * wide,
        along,
        Math.cos(turn(step)) * wide,
      ];
      const facing = [Math.sin(turn(0.5)), Math.cos(turn(0.5))] as const;
      for (const point of [at(low, 0), at(low, 1), at(high, 0), at(high, 0), at(low, 1), at(high, 1)]) corner(PARTS.body, point, facing);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('aPart', new THREE.Float32BufferAttribute(parts, 1));
  return geometry;
}

/** Drawn over the bodies, as a bolt is, the crown under the streak and both under what is flung. */
function flungMaterial({ length, width, colors, streak, crown }: FlungShape): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: false,
    toneMapped: false,
    side: THREE.DoubleSide,
    forceSinglePass: true,
    uniforms: {
      uHead: { value: new THREE.Vector3() },
      uTail: { value: new THREE.Vector3() },
      uTurn: { value: new THREE.Quaternion() },
      uSize: { value: new THREE.Vector4(length, width, streak.width / 2, crown) },
      uColors: { value: colors.map(([, color]) => shown(color)) },
      uStops: { value: new THREE.Vector4(...colors.map(([share]) => share)) },
      uDark: { value: shown(streak.dark) },
      uLight: { value: shown(streak.light) },
      uAlpha: { value: 1 },
      uWhole: { value: 1 },
      uT: { value: 0 },
    },
    vertexShader: /* glsl */ `
      attribute float aPart;
      uniform vec3 uHead, uTail; uniform vec4 uTurn, uSize; uniform float uWhole;
      varying float vPart, vLit; varying vec2 vAt;
      vec3 turned(vec3 v) { return v + 2.0 * cross(uTurn.xyz, cross(uTurn.xyz, v) + uTurn.w * v); }
      void main() {
        vPart = aPart; vAt = position.xy;
        vLit = 0.72 + 0.28 * dot(turned(normal), normalize(vec3(0.35, 0.85, 0.4)));
        if (aPart < 0.5) {
          vec3 at = vec3(position.x * uSize.y, (position.y - 1.0) * uSize.x, position.z * uSize.y);
          gl_Position = projectionMatrix * viewMatrix * vec4(uHead + turned(at), 1.0);
          return;
        }
        vec4 viewed;
        if (aPart < 1.5) {
          // It ends at the middle of what is flung, whose point stays clear of it, and once that struck in the body.
          viewed = viewMatrix * vec4(mix(uTail, uHead + turned(vec3(0.0, -0.6 * uSize.x * uWhole, 0.0)), position.x), 1.0);
          vec2 along = (viewMatrix * vec4(uHead - uTail, 0.0)).xy;
          viewed.xy += normalize(vec2(-along.y, along.x) + 1e-5) * position.y * uSize.z * pow(position.x, 0.6);
        } else {
          viewed = viewMatrix * vec4(uHead + turned(vec3(0.0, -0.55 * uSize.x, 0.0)), 1.0);
          viewed.xy += position.xy * uSize.w;
        }
        gl_Position = projectionMatrix * viewed;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColors[4]; uniform vec4 uStops; uniform vec3 uDark, uLight; uniform float uAlpha, uWhole, uT;
      varying float vPart, vLit; varying vec2 vAt;
      void main() {
        if (vPart < 0.5) {
          if (!gl_FrontFacing || uWhole <= 0.0) discard;
          vec3 color = mix(uColors[0], uColors[1], smoothstep(uStops.x, uStops.y, vAt.y));
          color = mix(color, uColors[2], smoothstep(uStops.y, uStops.z, vAt.y));
          color = mix(color, uColors[3], smoothstep(uStops.z, uStops.w, vAt.y));
          gl_FragColor = vec4(color * vLit, uAlpha);
          return;
        }
        float alpha; vec3 color;
        if (vPart < 1.5) {
          // Two brush strokes, the lighter within the darker, torn toward the tail.
          float torn = 0.16 * sin(vAt.x * 21.0 - uT * 26.0) * (1.0 - vAt.x);
          float off = abs(vAt.y + torn);
          float body = 1.0 - smoothstep(0.72, 0.95, off), core = 1.0 - smoothstep(0.22, 0.5, off);
          alpha = body * (0.75 + 0.25 * core) * pow(vAt.x, 0.8) * uAlpha;
          color = mix(uDark, uLight, core * vAt.x);
        } else {
          if (uWhole <= 0.0) discard;
          // Tongues of fire, every other one long, red at their tips.
          float around = atan(vAt.y, vAt.x), away = length(vAt);
          float tongues = 0.62 + 0.2 * sin(around * 7.0 + uT * 9.0) + 0.16 * sin(around * 11.0 - uT * 13.0);
          float inside = 1.0 - smoothstep(tongues - 0.08, tongues, away);
          alpha = inside * uAlpha;
          color = mix(uLight, uDark, smoothstep(0.35 * tongues, 0.95 * tongues, away));
        }
        if (alpha <= 0.004) discard;
        gl_FragColor = vec4(color, alpha);
      }`,
  });
}

const FLUNG_GEOMETRIES: Partial<Record<FlungKind, THREE.BufferGeometry>> = {};
const POINT_UP = new THREE.Vector3(0, 1, 0);

export class FlungMesh extends THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> {
  private readonly spinsPerSecond: number;
  private readonly heading = new THREE.Vector3();
  private readonly spin = new THREE.Quaternion();

  constructor(kind: FlungKind) {
    const shape = flungShape(kind);
    super((FLUNG_GEOMETRIES[kind] ??= flungGeometry(shape)), flungMaterial(shape));
    this.spinsPerSecond = shape.spinsPerSecond;
    this.renderOrder = 8;
  }

  /** The share of a way `meters` long that a streak covers. */
  static streakShare(meters: number): number {
    return STREAK_METERS / Math.max(meters, 1e-3);
  }

  /**
   * Shows it with its point at `head` and its streak from `tail`, `seconds` into its flight, `alpha` strong. It is gone
   * itself once it has `struck`, and only its streak runs on into the body. It spins unless it is `still`.
   */
  draw(head: THREE.Vector3, tail: THREE.Vector3, seconds: number, { alpha, struck, still }: { alpha: number; struck: boolean; still: boolean }): void {
    const { uniforms } = this.material;
    (uniforms['uHead']!.value as THREE.Vector3).copy(head);
    (uniforms['uTail']!.value as THREE.Vector3).copy(tail);
    this.heading.subVectors(head, tail);
    if (this.heading.lengthSq() > 1e-8) {
      (uniforms['uTurn']!.value as THREE.Quaternion)
        .setFromUnitVectors(POINT_UP, this.heading.normalize())
        .multiply(this.spin.setFromAxisAngle(POINT_UP, still ? 0 : seconds * this.spinsPerSecond * Math.PI * 2));
    }
    uniforms['uAlpha']!.value = alpha;
    uniforms['uWhole']!.value = struck ? 0 : 1;
    uniforms['uT']!.value = still ? 0 : seconds;
  }
}
