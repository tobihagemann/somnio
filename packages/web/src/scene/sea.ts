/**
 * The sea on the beach a boss keeps, where it stands off the line its land paints: its tide line, the
 * sand it leaves wet, and what her moves do to the water. It lies over the ground as one lit sheet, clear
 * where the sand is dry and where the sea lies as painted, so it takes the sun, the shadows, and the
 * world's look as the ground does. The water is the ground's own (`SEA_GLSL_FUNCTIONS`), so the beach and
 * the coast beside it are one sea. A wave's rollers are two instanced meshes, their bodies and the foam
 * tumbling before them, and nothing here adds a light or casts a shadow.
 */
import * as THREE from 'three';
import { BOSS_MOVES, clamp, hash2, tideAt } from '@somnio/core';
import type { Point, Rect } from '@somnio/core';
import type { TideMessage } from '@somnio/protocol';
import { glslFloat } from './glsl';
import { GROUND_GLSL_FUNCTIONS, GROUND_LATTICE_CELLS, SEA_GLSL_FUNCTIONS, SEA_PALETTE, waterFlow } from './groundMaterials';
import { noiseLattice } from './noiseLattice';

/** The name of the group the sea hangs on. */
const SEA_NAME = 'somnio-sea';

const { beach: BEACH, metersPerSecond: TIDE_SPEED } = BOSS_MOVES.aestas.tide;
const BEACH_WIDTH = BEACH.lanes * BEACH.laneMeters;
/** How far the sea is drawn past either side of the beach, and out from where the tide lies at its lowest. */
const SEA_REACH = { side: 10.48, offshore: 16 };
/** Over how many meters past either side of the beach a tide come in runs back to where the sea lies, so it stands in a wide bay. */
const BAY_METERS = 9;
/** How many meters of the sand a tide going out leaves dry behind it a second. */
const SAND_DRIES = 0.45;
/** Over the ground, and under every shade and mark on it. */
const SEA_LIFT = 0.015;

const FOAM_COLOR = SEA_PALETTE[3];

/** How fast the lace on a lane runs, in cells of the noise's lattice a second: up the beach with a flood, and back down it, at ease and as the boss pulls the water out. */
const LACE_SPEED = { flood: 3.2, ebb: 0.9, pull: 5 };

/** How long after a wave the water it left on its lanes takes to drain, how long the sand takes to dry, and how long that water takes while the boss pulls it back. */
const FILM_SECONDS = 5;
const DAMP_SECONDS = 9;
const PULLED_FILM_SECONDS = 2.2;
/** How fast a pull's water runs down the beach as it bursts out, and how long it takes to run off. */
const SURGE = { metersPerSecond: 26, seconds: 1.1 };

/** How far out from the tide line a wave rises. */
const WAVE_OFFSHORE_METERS = 9;
/** How many balls of foam tumble before each roller, over how much of its lane. */
const FOAM = { count: 22, width: BEACH.laneMeters - 0.2 };

/** A burst of foam: how many balls it throws, how long it lasts, and how fast they fly out and up, in meters a second. */
const SPRAY = { bursts: 6, count: 34, seconds: 0.75, out: 1.9, up: 3.4, falls: 10, ball: 0.13 };

/** What a boss's moves do to the beach round `spot` as a frame draws it. */
export interface BeachMoves {
  spot: Point;
  /** A wave over the lanes it floods: standing `gathered` of the way in from the sea while it warns, then rolling, its `front` so many meters down the beach. */
  wave?: { lanes: readonly number[]; reach: number; gathered: number; front?: number };
  /** A pull through the lanes that stayed dry: `gathered` of the way to bursting out, then `burst` seconds since it did. */
  pull?: { lanes: readonly number[]; gathered: number; burst?: number };
}

/** The line of the sea a land paints, as `SEA_GLSL_FUNCTIONS` reads it. */
interface SeaShore {
  uSeaLine: { value: THREE.DataTexture };
  uSeaLineAt: { value: THREE.Vector2 };
}

/** The z of the sea's line under each of the columns `rect` is as wide as (`GroundField.sea`). */
export function seaShore(line: Float32Array, rect: Rect): SeaShore {
  const texture = new THREE.DataTexture(line, line.length, 1, THREE.RedFormat, THREE.FloatType);
  texture.needsUpdate = true;
  const texel = rect.width / line.length;
  return { uSeaLine: { value: texture }, uSeaLineAt: { value: new THREE.Vector2(rect.x + texel / 2, texel) } };
}

const LANES = BEACH.lanes;

/** The sheet's fragment, by what it replaces in three's. Each layer lies over the ones before it, and their cover together is how much of the ground it hides. */
const SHEET = {
  declarations: /* glsl */ `varying vec3 vSeaPosition;
uniform float uGroundFlow[${waterFlow(0).length}];
uniform vec3 uSeaPalette[${SEA_PALETTE.length}];
uniform vec4 uSeaBeach;
uniform float uSeaTide, uSeaSoaked, uSeaFront, uSeaSurge;
uniform vec2 uSeaLace;
uniform float uSeaFlood[${LANES}], uSeaFilm[${LANES}], uSeaDamp[${LANES}], uSeaPull[${LANES}];
${GROUND_GLSL_FUNCTIONS}
${SEA_GLSL_FUNCTIONS}
vec4 seaOver(vec4 under, vec3 color, float cover) {
  float whole = cover + under.a * (1.0 - cover);
  return vec4((color * cover + under.rgb * under.a * (1.0 - cover)) / max(whole, 0.0001), whole);
}`,
  color: /* glsl */ `vec2 p = vSeaPosition.xz;
float along = p.y - uSeaBeach.y, across = p.x - uSeaBeach.x;
float beside = max(-across, across - uSeaBeach.z);
// The tide moves the line its land paints, and past the beach's sides the line runs back to where it lies.
float painted = seaLine(p.x), taken = 1.0 - smoothstep(0.3, ${glslFloat(BAY_METERS)}, beside);
float line = painted - (uSeaBeach.w - uSeaTide) * taken, sand = line - uSeaBeach.y;
float d = seaPast(p, line), standing = seaPast(p, painted);
int lane = int(clamp(floor(across / ${glslFloat(BEACH.laneMeters)}), 0.0, ${glslFloat(LANES - 1)}));
bool onLane = beside < 0.0 && along > -0.7 + 0.8 * groundNoise(vec2(p.x * 1.6, 21.0));
float flood = onLane ? uSeaFlood[lane] : 0.0, film = onLane ? uSeaFilm[lane] : 0.0;
float damp = onLane && (flood <= 0.0 || along > uSeaFront) ? uSeaDamp[lane] : 0.0, pull = onLane ? uSeaPull[lane] : 0.0;
if (d + uSeaTide - uSeaSoaked < -3.0 && flood + film + damp + pull <= 0.0) discard;
vec3 base = uSeaPalette[0], deep = uSeaPalette[1], pale = uSeaPalette[2], foam = uSeaPalette[3], wetSand = uSeaPalette[4];
vec4 sea = vec4(wetSand, 0.0);
vec2 slope = vec2(0.0);
float rough = 0.7;
// How far into its lane the point lies, and whether water stands in the lane beside it too, so two flooded lanes have no seam.
float inLane = fract(across / ${glslFloat(BEACH.laneMeters)}) * ${glslFloat(BEACH.laneMeters)};
float side = min(inLane, ${glslFloat(BEACH.laneMeters)} - inLane);
int other = clamp(lane + (inLane < ${glslFloat(BEACH.laneMeters / 2)} ? -1 : 1), 0, ${LANES - 1});
float rag = 0.3 * groundNoise(p * 2.3 + 5.0);
// The sand a tide on its way out leaves wet, up to where it last stood, and what a wave left so in its lanes, none of it over the sea as painted.
float soaked = smoothstep(-2.6, -0.1, d + 0.7 * (groundNoise(vec2(p.x * 0.9, 77.0)) - 0.5) + taken * (uSeaTide - uSeaSoaked));
soaked *= standing > 0.0 ? 0.0 : smoothstep(0.0, 0.3, painted - line + taken * (uSeaTide - uSeaSoaked));
soaked = max(soaked, damp * smoothstep(0.0, 0.5, side - rag + 0.12 + uSeaDamp[other]) * (1.0 - smoothstep(-0.2, 0.1, standing)));
sea = seaOver(sea, wetSand, 0.5 * soaked);
if (d > 0.0) {
  GroundSurface water = seaWater(p, d, base, deep, pale, foam);
  water.color = seaByNight(water.color, d, pale, foam, fogFar);
  // Where the sea lies as painted the ground draws it already, so the sheet adds only what the two together lack.
  float cover = seaCover(d), drawn = seaCover(standing);
  cover = mix(max(cover - drawn, 0.0) / (1.0 - drawn), cover, smoothstep(0.0, 0.3, d - standing));
  sea = seaOver(sea, water.color, cover);
  slope = water.slope;
  rough = water.roughness;
}
if (d < 0.6 && flood + film + pull > 0.0) {
  float beyond = 1.0 - smoothstep(0.1, 0.6, d);
  if (flood > 0.0) {
    float behind = along - uSeaFront + 0.5 * (groundNoise(vec2(p.x * 2.1, uSeaLace.x)) - 0.5);
    float cover = smoothstep(0.0, 0.25, behind) * smoothstep(0.0, 0.25, side - rag + 0.15 + uSeaFlood[other]) * beyond;
    vec3 swirl = groundBump(p * vec2(1.1, 0.8) + vec2(0.0, uSeaLace.x));
    float lace = 1.0 - smoothstep(0.0, 0.2, groundStones(p * vec2(1.5, 1.1) + vec2(0.0, uSeaLace.x) + 0.6 * swirl.xy, 0.9).x);
    // The lace tears into rafts the further it is behind, over long streaks of the water still running up.
    float raft = smoothstep(0.3, 0.62, groundNoise(p * vec2(0.62, 0.4) + vec2(3.0, uSeaLace.x * 0.5)) + 0.4 * (1.0 - smoothstep(1.0, 5.0, behind)));
    float streak = smoothstep(0.62, 0.82, groundNoise(vec2(p.x * 3.4, p.y * 0.35 + uSeaLace.x * 0.5) + 61.0));
    float white = max(1.0 - smoothstep(0.3, 1.9, behind), max(lace * raft * 0.95, streak * 0.45));
    vec3 water = mix(mix(base, pale, 0.42 + 0.3 * swirl.x), foam, 0.1 * swirl.y);
    sea = seaOver(sea, mix(water, foam, white), cover * mix(0.93, 1.0, white));
    slope = mix(slope, swirl.yz * 0.12, cover);
    rough = mix(rough, mix(0.58, 1.0, white), cover);
  } else if (film > 0.0) {
    // What the wave left runs back down to the sea, its last edge a thread of foam.
    float left = along - (1.0 - film) * sand + 1.2 * (groundNoise(vec2(p.x * 1.1, 9.0)) - 0.5);
    float cover = smoothstep(0.0, 0.5, left) * smoothstep(0.0, 0.25, side - rag + 0.15 + step(0.001, uSeaFilm[other])) * beyond;
    float lace = 1.0 - smoothstep(0.0, 0.13, groundStones(p * vec2(1.5, 1.1) - vec2(0.0, uSeaLace.y), 0.9).x);
    float raft = smoothstep(0.42, 0.66, groundNoise(p * vec2(0.7, 0.45) + vec2(3.0, -uSeaLace.y)));
    float white = max((1.0 - smoothstep(0.06, 0.2, abs(left - 0.25))) * 0.9, lace * raft * (0.35 + 0.6 * film));
    sea = seaOver(sea, mix(mix(base, pale, 0.45), foam, white), cover * mix(0.22 + 0.42 * film, 0.95, white));
    rough = mix(rough, 0.6, cover * 0.6);
  }
  if (pull > 0.0) {
    // A rip current: water gathering from the lane's sides, streaming out to sea, then all of it at once.
    float burst = uSeaSurge < 0.0 ? 0.0 : 1.0;
    float narrow = mix(mix(1.8, -0.6, pull), -0.6, burst);
    float streaks = groundNoise(vec2(p.x * 2.6 + 0.5 * groundNoise(p * 0.7), p.y * 0.42 - uSeaLace.y)) * 0.65 + 0.35 * groundNoise(vec2(p.x * 6.0, p.y * 0.9 - uSeaLace.y * 1.7));
    float gone = burst * smoothstep(0.0, 1.0, (uSeaSurge - along) / 14.0);
    float cover = smoothstep(narrow, narrow + 0.5, ${glslFloat(BEACH.laneMeters / 2)} - side) * smoothstep(0.0, 0.2, side - 0.5 * rag) * beyond;
    float white = smoothstep(0.52, 0.7, streaks) * (0.6 + 0.4 * pull);
    float crest = burst * (1.0 - smoothstep(0.0, 2.2, abs(along - uSeaSurge + 1.6 * groundNoise(vec2(p.x * 1.9, 31.0)))));
    white = max(white, crest);
    float strength = mix(0.2 + 0.4 * pull, 0.95 * (1.0 - gone), burst * step(along, uSeaSurge + 1.0));
    sea = seaOver(sea, mix(mix(mix(foam, pale, 0.7), base, burst), foam, white), cover * max(strength + 0.4 * white * (1.0 - burst), crest));
    rough = mix(rough, mix(0.58, 1.0, white), cover);
  }
}
if (sea.a <= 0.004) discard;
float groundContact = 0.0;
vec4 diffuseColor = vec4(sea.rgb, sea.a * smoothstep(0.0, 1.5, ${glslFloat(SEA_REACH.side)} - beside));`,
  normal: `normal = normalize((viewMatrix * vec4(normalize(vec3(-slope.x, 1.0, -slope.y)), 0.0)).xyz);`,
  roughness: 'float roughnessFactor = rough;',
};

/** A sector's beach as the sea on it stands: laid round `spot`, the tide on its way since `atMs` from `from` to `to`. */
interface Tide {
  sector: string;
  spot: Point;
  from: number;
  to: number;
  atMs: number;
}

/** The sea on the one beach in view. */
export class Sea {
  readonly root = new THREE.Group();
  private tide: Tide | undefined;
  private readonly sheet: THREE.Mesh;
  private readonly rollers: THREE.InstancedMesh;
  private readonly foam: THREE.InstancedMesh;
  private readonly spray: THREE.InstancedMesh;
  /** The bursts of foam under way, the newest last. */
  private bursts: { at: Point; scale: number; atMs: number }[] = [];
  private readonly film = new Float32Array(LANES);
  private readonly damp = new Float32Array(LANES);
  /** How many cells the water running back down the beach has run since it began to. */
  private ebbed = 0;
  private line: THREE.DataTexture | undefined;
  private readonly uniforms = {
    uGroundFlow: { value: waterFlow(0) },
    uNoiseLattice: { value: noiseLattice() },
    uSeaPalette: { value: SEA_PALETTE.map((hex) => new THREE.Color(hex)) },
    uSeaLine: { value: noiseLattice() },
    uSeaLineAt: { value: new THREE.Vector2(0, 1) },
    uSeaBeach: { value: new THREE.Vector4() },
    uSeaTide: { value: BEACH.depth },
    uSeaSoaked: { value: BEACH.depth },
    uSeaFront: { value: 0 },
    uSeaSurge: { value: -1 },
    uSeaLace: { value: new THREE.Vector2() },
    uSeaFlood: { value: new Float32Array(LANES) },
    uSeaFilm: { value: this.film },
    uSeaDamp: { value: this.damp },
    uSeaPull: { value: new Float32Array(LANES) },
  };

  constructor() {
    this.root.name = SEA_NAME;
    this.root.visible = false;
    const width = BEACH_WIDTH + 2 * SEA_REACH.side;
    const depth = BEACH.depth + SEA_REACH.offshore + 1;
    this.sheet = new THREE.Mesh(new THREE.PlaneGeometry(width, depth).rotateX(-Math.PI / 2).translate(0, 0, depth / 2 - 1), this.sheetMaterial());
    this.sheet.renderOrder = -2;
    this.sheet.receiveShadow = true;
    this.rollers = new THREE.InstancedMesh(
      rollerGeometry(),
      new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, roughness: 0.62, side: THREE.DoubleSide }),
      LANES,
    );
    const ball = new THREE.IcosahedronGeometry(1, 1);
    const foam = new THREE.MeshStandardMaterial({ color: FOAM_COLOR, roughness: 1 });
    this.foam = new THREE.InstancedMesh(ball, foam, LANES * FOAM.count);
    this.spray = new THREE.InstancedMesh(ball, foam, SPRAY.bursts * SPRAY.count);
    for (const mesh of [this.rollers, this.foam, this.spray]) {
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.receiveShadow = true;
      // They move every frame, so no bounds hold them.
      mesh.frustumCulled = false;
      mesh.visible = false;
    }
    this.root.add(this.sheet, this.rollers, this.foam, this.spray);
  }

  private sheetMaterial(): THREE.MeshStandardMaterial {
    const material = new THREE.MeshStandardMaterial({ transparent: true, depthWrite: false, metalness: 0 });
    material.defines = { ...material.defines, LOOK_GROUND: '' };
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms);
      shader.vertexShader = `varying vec3 vSeaPosition;\n${shader.vertexShader.replace(
        '#include <project_vertex>',
        '#include <project_vertex>\nvSeaPosition = (modelMatrix * vec4(transformed, 1.0)).xyz;',
      )}`;
      shader.fragmentShader = `${SHEET.declarations}\n${shader.fragmentShader
        .replace('vec4 diffuseColor = vec4( diffuse, opacity );', SHEET.color)
        .replace('#include <roughnessmap_fragment>', SHEET.roughness)
        .replace('#include <normal_fragment_maps>', SHEET.normal)}`;
    };
    material.customProgramCacheKey = () => SEA_NAME;
    return material;
  }

  /**
   * The tide of a sector's beach, as the server last said it turned. Answers how many meters further up the
   * beach it is now to end than before, below 0 where it ebbs, and 0 for a beach just come into view.
   */
  turn({ sector, x, z, meters, to }: TideMessage, nowMs: number): number {
    if (this.tide?.sector !== sector) this.clear();
    const taken = this.tide === undefined ? 0 : this.tide.to - to;
    this.tide = { sector, spot: { x, z }, from: meters, to, atMs: nowMs };
    const [west, north] = [x - BEACH_WIDTH / 2, z - BEACH.northMeters];
    this.sheet.position.set(x, SEA_LIFT, north);
    this.uniforms.uSeaBeach.value.set(west, north, BEACH_WIDTH, BEACH.depth);
    this.root.visible = true;
    return taken;
  }

  /** The line of the sea the sector paints over `rect`, which its tide moves, or `undefined` for one that paints none, whose sea lies straight where its tide is out. */
  shore(sector: string, line: Float32Array | undefined, rect: Rect): void {
    if (this.tide?.sector !== sector) return;
    const { uniforms } = this;
    this.line?.dispose();
    const { uSeaLine, uSeaLineAt } = seaShore(line ?? Float32Array.of(this.tide.spot.z - BEACH.northMeters + BEACH.depth), rect);
    this.line = uSeaLine.value;
    uniforms.uSeaLine.value = uSeaLine.value;
    uniforms.uSeaLineAt.value.copy(uSeaLineAt.value);
  }

  /** The sector left the view, or, with none named, the space did. */
  clear(sector?: string): void {
    if (sector !== undefined && this.tide?.sector !== sector) return;
    this.tide = undefined;
    this.bursts = [];
    this.film.fill(0);
    this.damp.fill(0);
    this.uniforms.uSeaSoaked.value = BEACH.depth;
    this.root.visible = false;
  }

  /** Draws the sea as it stands now, `seconds` being the look's own clock, which stands under reduced motion, and `moves` what the boss of the beach does. */
  tick(dt: number, seconds: number, nowMs: number, moves: BeachMoves | undefined): void {
    if (this.tide === undefined) return;
    const { spot, from, to, atMs } = this.tide;
    const here = moves !== undefined && moves.spot.x === spot.x && moves.spot.z === spot.z ? moves : undefined;
    const { uniforms } = this;
    uniforms.uSeaTide.value = tideAt(from, to, TIDE_SPEED, (nowMs - atMs) / 1000);
    uniforms.uSeaSoaked.value = Math.min(uniforms.uSeaTide.value, uniforms.uSeaSoaked.value + SAND_DRIES * dt);
    uniforms.uGroundFlow.value = waterFlow(seconds);
    const { wave, pull } = here ?? {};
    // The ebb's speed changes under way, so how far it ran is added up, from the first of it on.
    const ebbs = pull !== undefined || this.film.some((film) => film > 0);
    this.ebbed = ebbs ? this.ebbed + dt * THREE.MathUtils.lerp(LACE_SPEED.ebb, LACE_SPEED.pull, pull?.gathered ?? 0) : 0;
    uniforms.uSeaLace.value.set((seconds * LACE_SPEED.flood) % GROUND_LATTICE_CELLS, this.ebbed);
    const rolling = wave?.front !== undefined;
    const drains = dt / (pull === undefined ? FILM_SECONDS : PULLED_FILM_SECONDS);
    for (let lane = 0; lane < LANES; lane += 1) {
      const floods = rolling && wave.lanes.includes(lane);
      uniforms.uSeaFlood.value[lane] = floods ? 1 : 0;
      this.film[lane] = floods ? 1 : Math.max(0, this.film[lane]! - drains);
      const pulled = pull?.lanes.includes(lane) === true;
      uniforms.uSeaPull.value[lane] = pulled ? Math.max(0.02, pull.gathered ** 1.5) : 0;
      this.damp[lane] = floods ? 1 : pulled ? Math.max(this.damp[lane]!, pull.gathered) : Math.max(0, this.damp[lane]! - dt / DAMP_SECONDS);
    }
    uniforms.uSeaFront.value = wave?.front ?? 0;
    uniforms.uSeaSurge.value = pull?.burst === undefined ? -1 : pull.burst * SURGE.metersPerSecond;
    this.drawRollers(wave, seconds);
    this.drawSpray(nowMs);
  }

  /** The z of the sea's edge at `x` as the tide stands, before what the shader roughens it by, or `undefined` with no beach in view. */
  lineAt(x: number): number | undefined {
    if (this.tide === undefined || this.line === undefined) return undefined;
    const { uSeaLineAt, uSeaBeach, uSeaTide } = this.uniforms;
    const line = this.line.image.data as Float32Array;
    const column = clamp(Math.round((x - uSeaLineAt.value.x) / uSeaLineAt.value.y), 0, line.length - 1);
    const beside = Math.max(uSeaBeach.value.x - x, x - uSeaBeach.value.x - uSeaBeach.value.z);
    return line[column]! - (uSeaBeach.value.w - uSeaTide.value) * (1 - THREE.MathUtils.smoothstep(beside, 0.3, BAY_METERS));
  }

  /** How far past the tide's line a point of the sector lies, in meters, 0 on dry sand and for every sector but the beach in view. */
  past(sector: string, { x, z }: Point): number {
    const line = this.tide?.sector === sector ? this.lineAt(x) : undefined;
    return line === undefined ? 0 : Math.max(0, z - line);
  }

  /** Foam bursts up at a point, `scale` times as large as round a dreamer. */
  splash({ x, z }: Point, scale: number, nowMs: number): void {
    this.bursts = [...this.bursts, { at: { x, z }, scale, atMs: nowMs }].slice(-SPRAY.bursts);
  }

  private drawSpray(nowMs: number): void {
    this.bursts = this.bursts.filter(({ atMs }) => nowMs - atMs < SPRAY.seconds * 1000);
    let balls = 0;
    for (const { at, scale, atMs } of this.bursts) {
      const elapsed = (nowMs - atMs) / 1000;
      const reach = Math.sqrt(scale);
      for (let ball = 0; ball < SPRAY.count; ball += 1) {
        // Each ball's way is its place's own, so a burst is ragged and every burst alike.
        const of = (salt: number): number => hash2(ball, salt, 0);
        const turn = ball * 2.4 + of(1);
        const away = reach * (0.15 + 0.3 * of(2) + SPRAY.out * (0.15 + 0.85 * of(3)) * elapsed);
        const up = 0.25 + reach * SPRAY.up * (0.35 + 0.75 * of(4)) * elapsed - (SPRAY.falls / 2) * elapsed ** 2;
        const size = SPRAY.ball * reach * (0.35 + 0.8 * of(5) ** 2) * (1 - (elapsed / SPRAY.seconds) ** 2);
        this.spray.setMatrixAt(
          balls,
          MATRIX.makeScale(size, size, size).setPosition(at.x + Math.sin(turn) * away, Math.max(0, up), at.z + Math.cos(turn) * away),
        );
        balls += 1;
      }
    }
    this.spray.count = balls;
    this.spray.visible = balls > 0;
    this.spray.instanceMatrix.needsUpdate = true;
  }

  /** Whether a pull that burst out `burst` seconds ago still runs down the beach. */
  static surges(burst: number): boolean {
    return burst < SURGE.seconds;
  }

  /** Each roller stands off its lane and comes in as the wave gathers, whole as it breaks at the tide line, and sinks as it runs out at the beach's far end. */
  private drawRollers(wave: BeachMoves['wave'], seconds: number): void {
    const shows = wave !== undefined && this.tide !== undefined;
    this.rollers.visible = this.foam.visible = shows;
    if (!shows) return;
    const { spot } = this.tide!;
    const front = wave.front ?? wave.reach + WAVE_OFFSHORE_METERS * (1 - wave.gathered);
    const swell = wave.front === undefined ? 0.15 + 0.85 * wave.gathered ** 1.6 : clamp((wave.front + 1.4) / 2.5, 0.02, 1);
    const tumble = wave.front === undefined ? 0.25 + 0.5 * wave.gathered ** 4 : 1;
    const z = spot.z - BEACH.northMeters + front;
    let balls = 0;
    wave.lanes.forEach((lane, index) => {
      const x = spot.x - BEACH_WIDTH / 2 + (lane + 0.5) * BEACH.laneMeters;
      this.rollers.setMatrixAt(index, MATRIX.makeScale(1, swell, 0.55 + 0.45 * swell).setPosition(x, SEA_LIFT, z));
      for (let ball = 0; ball < FOAM.count; ball += 1) {
        const size = tumble * swell * (0.1 + 0.12 * Math.abs(Math.sin(seconds * 6 + ball * 2.4 + lane)));
        MATRIX.makeScale(size, size, size).setPosition(
          x + ((ball + 0.5) / FOAM.count - 0.5) * FOAM.width,
          0.1 + 0.26 * swell * Math.abs(Math.sin(seconds * 9 + ball * 1.7 + lane)),
          z - 0.6 - 0.4 * Math.abs(Math.cos(seconds * 7 + ball * 1.3)),
        );
        this.foam.setMatrixAt(balls, MATRIX);
        balls += 1;
      }
    });
    this.rollers.count = wave.lanes.length;
    this.foam.count = balls;
    this.rollers.instanceMatrix.needsUpdate = true;
    this.foam.instanceMatrix.needsUpdate = true;
  }

  /** Compiles what the sea draws with, so the first beach in view, and its first wave, compile nothing. */
  async compile(renderer: Pick<THREE.WebGLRenderer, 'compileAsync'>, camera: THREE.Camera, scene: THREE.Scene): Promise<void> {
    await renderer.compileAsync(this.root, camera, scene);
  }
}

const MATRIX = new THREE.Matrix4();

/** A roller's outline from its long back over its crest to its foot, each a point behind its front and over the sand, with the color it stands in. */
const ROLLER: readonly (readonly [back: number, up: number, color: number])[] = [
  [3.1, 0, 0x7cc8bc],
  [2.3, 0.1, 0x72c4ba],
  [1.5, 0.27, 0x5fbab4],
  [0.85, 0.58, 0x4aa9a6],
  [0.35, 0.88, 0x74c8c2],
  [0, 1.04, 0xd4f3ec],
  [-0.32, 1.02, 0xfafffb],
  [-0.58, 0.9, 0xfafffb],
  [-0.7, 0.7, 0xeafaf5],
  [-0.5, 0.58, 0x5fb8b6],
  [-0.24, 0.4, 0x237b86],
  [-0.2, 0.18, 0x237b86],
  [-0.44, 0, 0xc8efe8],
];

/** How far behind its front a roller's back begins to clear, and where it is gone. */
const BACK_CLEARS = { from: 0.6, to: 3 };

/**
 * One roller across a lane, its crest uneven and its ends drawn in and swept back, each just over its lane's
 * side, so two side by side leave no gap. Its long back clears into the sea it rises from, sooner toward its
 * ends, so no edge of it shows on the water.
 */
function rollerGeometry(): THREE.BufferGeometry {
  const across = 18;
  const half = BEACH.laneMeters / 2 + 0.06;
  const positions: number[] = [];
  const colors: number[] = [];
  const index: number[] = [];
  const color = new THREE.Color();
  for (let column = 0; column <= across; column += 1) {
    const x = (column / across) * 2 * half - half;
    const whole = Math.min(1, (half - Math.abs(x)) / 0.5);
    const lift = (0.55 + 0.45 * whole) * (1 + 0.09 * Math.sin(column * 1.9 + 1));
    ROLLER.forEach(([back, up, hex], row) => {
      positions.push(x, up * lift, back + 0.12 * Math.sin(column * 1.3) + (1 - whole) * 0.35);
      color.set(hex);
      const cleared = THREE.MathUtils.smoothstep(back * (1.8 - 0.8 * whole), BACK_CLEARS.from, BACK_CLEARS.to);
      colors.push(color.r, color.g, color.b, 1 - cleared);
      if (column === across || row === ROLLER.length - 1) return;
      const here = column * ROLLER.length + row;
      const next = here + ROLLER.length;
      index.push(here, next, here + 1, next, next + 1, here + 1);
    });
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}
