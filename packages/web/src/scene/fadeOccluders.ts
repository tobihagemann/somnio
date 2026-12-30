/**
 * What hides enough of the player's own body or their target from the camera thins around that body until
 * it shows through, and is whole again once it no longer does. Only the spot round the body thins, across
 * every placement there that stands before it. Past the spot each draws as it always does, and its shadow
 * and a lamp's halo stay.
 */
import * as THREE from 'three';
import { ACROSS_VIEW, TOWARD_CAMERA, UP_VIEW } from './cameraVectors';
import { glslFloat } from './glsl';
import { GROUND_DRAW_ORDER, TURF_STENCIL } from './turf';
import { entry } from './weakEntry';

/**
 * How long until each ray is cast again, in seconds of the scene's clock. Each is cast in the first frame
 * after it is due, so within 0.1 s at 45 frames a second. The rays take turns, since under trees of 5,000
 * triangles each, casting all of them at once would show in a frame's script.
 */
const LOOK_SECONDS = 0.075;
/** How much of a body, of the points looked for on it, must be hidden for its spot to open. */
const HIDDEN_SHARE = 0.4;
/** How long a spot takes to open, and to close. */
const OPEN_SECONDS = 0.18;
/** How far a spot reaches, as the camera sees it, from the line between the body's feet and its head, and how far from that line it starts to melt into what is whole. */
const SPOT_METERS = { whole: 1.8, melting: 0.45 };
/** How much of a placement is left to see in the middle of a spot. */
const LEFT_IN_SPOT = 0.6;
/**
 * From where to where a thing comes to count as standing before a body, over the ground toward the camera.
 * It starts a little behind the body and comes on softly, for a wall that runs past it. A sharp cut would
 * end the spot in a line across the wall, and at a joint the end of the wall's next piece would show
 * through the piece before.
 */
const BEFORE_METERS = { from: -0.6, to: 0.25 };
/**
 * From where to where a thing stands high enough over the body's ground to hide anything, so the floor a
 * body stands on stays whole. It starts at the ground, or the foot of a wall that thins would show as a
 * line on it.
 */
const ABOVE_METERS = { from: 0, to: 0.35 };
/** What stands no higher than this, a flat tile, would thin too little to see, so no spot reaches it. */
const FLAT_METERS = 0.02;
/** How far toward the camera something can stand and still hide a body, further than the tallest placement reaches along the view. */
const REACH_METERS = 30;
/** The player's own body and their target. */
const KEPT_BODIES = 2;
/** How many spots are drawn at once: one for each body kept in sight, and one that closes over the last target. */
const SPOT_POOL_SIZE = KEPT_BODIES + 1;

/**
 * When a spot draws: over the combat effects and all else that lights or lies on a body or the ground, so
 * what is behind a wall is seen through it as the bodies are. By then the blades have lost their own depth
 * to the ground under them, which at a wall's foot lies behind the wall. So which blades the wall stands
 * before is marked while they still have it.
 */
export const SPOT_ORDER = { overTurf: (GROUND_DRAW_ORDER.ground + GROUND_DRAW_ORDER.depth) / 2, depth: 8.2, veil: 8.4 } as const;
/**
 * The draw orders of what draws over the spots: where they start, and how far apart two whole orders lie
 * there. An order of up to 8 so stays under 9, from where a drop's name and the combat's numbers draw.
 */
const OVER_SPOTS = { from: 8.5, step: 0.05 } as const;

/** A body to keep in sight: the points looked for, the same number each time, and the line its spot opens round. */
export interface KeptBody {
  id: string;
  points: readonly THREE.Vector3[];
  feet: THREE.Vector3;
  head: THREE.Vector3;
}

interface Spot {
  id: string;
  /** Whether something hid each of the body's points as it was last looked for. */
  hidden: boolean[];
  feet: THREE.Vector3;
  /** From the feet to the head. */
  rise: THREE.Vector3;
  /** How far it has opened, from 0 to 1. */
  open: number;
}

/**
 * A placement as it stands: the ball round the meshes that hide anything, and those meshes. What lets
 * light through, a lantern's glass, hides nothing, and neither does what else hangs on the placement, a
 * lamp's halo.
 */
interface Occluder {
  sphere: THREE.Sphere;
  meshes: THREE.Mesh[];
  /** Measured by every vertex, so only once a spot or a ray comes near. */
  reach: Reach | undefined;
}

/** How far a placement reaches: what it covers across the view and up it, how far it comes over the ground toward the camera, and how high it stands. */
interface Reach {
  seen: THREE.Box2;
  toward: number;
  top: number;
}

/** What a material's meshes draw with while a spot reaches them: all but the spots, then in them the mark on the blades behind, the nearest face's depth, and that face thinned. */
interface SpotMaterials {
  around: THREE.Material;
  overTurf: THREE.Material;
  depth: THREE.Material;
  veil: THREE.Material;
}

/** A mesh a spot reaches: what it drew with, and the three meshes that draw it in the spots. */
interface OpenedMesh {
  mesh: THREE.Mesh;
  material: THREE.Material;
  inSpots: THREE.Mesh[];
}

/** What a placement's mesh draws with. Every object model's meshes have one lit material each, which the spots' copies rely on. */
const materialOf = (mesh: THREE.Mesh): THREE.Material => mesh.material as THREE.Material;

/** A mesh drawn as `mesh` is, with another material. One on bones, as a movement's joined parts are, goes by the same bones. */
function sameShape(mesh: THREE.Mesh, material: THREE.Material): THREE.Mesh {
  const { isSkinnedMesh, skeleton, bindMatrix, boundingSphere } = mesh as THREE.SkinnedMesh;
  if (isSkinnedMesh !== true) return new THREE.Mesh(mesh.geometry, material);
  const part = new THREE.SkinnedMesh(mesh.geometry, material);
  part.bind(skeleton, bindMatrix);
  part.boundingSphere = boundingSphere;
  part.frustumCulled = false;
  return part;
}

const CAMERA_BEARING = new THREE.Vector2(TOWARD_CAMERA.x, TOWARD_CAMERA.z).normalize();
const onView = (point: THREE.Vector3, into = new THREE.Vector2()): THREE.Vector2 => into.set(point.dot(ACROSS_VIEW), point.dot(UP_VIEW));
const towardCamera = ({ x, z }: THREE.Vector3): number => x * CAMERA_BEARING.x + z * CAMERA_BEARING.y;

function reachOf(meshes: readonly THREE.Mesh[]): Reach {
  const reach = { seen: new THREE.Box2(), toward: -Infinity, top: -Infinity };
  const [vertex, at] = [new THREE.Vector3(), new THREE.Vector2()];
  for (const { geometry, matrixWorld } of meshes) {
    const positions = geometry.getAttribute('position');
    for (let index = 0; index < positions.count; index += 1) {
      vertex.fromBufferAttribute(positions, index).applyMatrix4(matrixWorld);
      reach.seen.expandByPoint(onView(vertex, at));
      reach.toward = Math.max(reach.toward, towardCamera(vertex));
      reach.top = Math.max(reach.top, vertex.y);
    }
  }
  return reach;
}

/** How much of what is drawn here the spots leave, from `LEFT_IN_SPOT` to 1. */
const SPOT_FUNCTIONS = `
uniform vec3 spotFeet[ ${SPOT_POOL_SIZE} ];
uniform vec3 spotRise[ ${SPOT_POOL_SIZE} ];
uniform float spotOpen[ ${SPOT_POOL_SIZE} ];
float leftBySpots() {
	float left = 1.0;
	for ( int i = 0; i < ${SPOT_POOL_SIZE}; i ++ ) {
		vec3 seen = - vViewPosition - ( viewMatrix * vec4( spotFeet[ i ], 1.0 ) ).xyz;
		vec2 body = ( viewMatrix * vec4( spotRise[ i ], 0.0 ) ).xy;
		float along = clamp( dot( seen.xy, body ) / max( dot( body, body ), 1e-6 ), 0.0, 1.0 );
		float off = length( seen.xy - body * along );
		vec3 at = seen * mat3( viewMatrix );
		float before = dot( at.xz - spotRise[ i ].xz * along, vec2( ${glslFloat(CAMERA_BEARING.x)}, ${glslFloat(CAMERA_BEARING.y)} ) );
		float thinned = spotOpen[ i ]
			* ( 1.0 - smoothstep( ${glslFloat(SPOT_METERS.melting)}, ${glslFloat(SPOT_METERS.whole)}, off ) )
			* smoothstep( ${glslFloat(BEFORE_METERS.from)}, ${glslFloat(BEFORE_METERS.to)}, before )
			* smoothstep( ${glslFloat(ABOVE_METERS.from)}, ${glslFloat(ABOVE_METERS.to)}, at.y );
		left = min( left, 1.0 - ${glslFloat(1 - LEFT_IN_SPOT)} * thinned );
	}
	return left;
}
`;

export class FadeOccluders {
  private spots: Spot[] = [];
  private readonly opened = new Map<THREE.Object3D, OpenedMesh[]>();
  private readonly occluders = new WeakMap<THREE.Object3D, Occluder>();
  /** By a placement, what moves in its place while it is still measured as it stood (`carry`). */
  private readonly movers = new WeakMap<THREE.Object3D, THREE.Object3D>();
  /** The spots' materials for each material, never freed, so their programs stay compiled. */
  private readonly materials = new WeakMap<THREE.Material, SpotMaterials>();
  /** What every spot material draws by, a place for each spot, with `spotOpen` 0 where there is none. */
  private readonly uniforms = {
    spotFeet: { value: Array.from({ length: SPOT_POOL_SIZE }, () => new THREE.Vector3()) },
    spotRise: { value: Array.from({ length: SPOT_POOL_SIZE }, () => new THREE.Vector3()) },
    spotOpen: { value: new Array<number>(SPOT_POOL_SIZE).fill(0) },
  };
  private readonly pointsPerBody: number;
  private readonly rays: number;
  /** The ray cast next. */
  private next = 0;
  /** How many rays are due, in part for the next. Starts with every one, so the first step looks for all. */
  private due: number;
  private readonly raycaster = new THREE.Raycaster(new THREE.Vector3(), TOWARD_CAMERA.clone().negate(), 0, REACH_METERS);
  private readonly offset = new THREE.Vector3();

  constructor(pointsPerBody: number) {
    this.pointsPerBody = pointsPerBody;
    this.rays = KEPT_BODIES * pointsPerBody;
    this.due = this.rays;
  }

  /**
   * Casts the rays now due for whether any of `placements` hides a point of `bodies`, which are at most
   * `KEPT_BODIES`, and takes every spot a step on. Then it opens the placements the spots reach, and closes
   * those they no longer do. The placements are asked for once, and only where a ray is cast or a spot is open.
   */
  step(dt: number, bodies: readonly KeptBody[], placements: () => readonly THREE.Object3D[]): void {
    const kept = bodies.map((body) => this.follow(body));
    this.due += (dt * this.rays) / LOOK_SECONDS;
    const casts = Math.min(Math.floor(this.due), this.rays);
    this.due %= 1;
    let standing: readonly THREE.Object3D[] | undefined;
    for (let cast = 0; cast < casts; cast += 1) {
      const at = Math.floor(this.next / this.pointsPerBody);
      const point = this.next % this.pointsPerBody;
      this.next = (this.next + 1) % this.rays;
      if (at < bodies.length) kept[at]!.hidden[point] = this.hides((standing ??= placements()), bodies[at]!.points[point]!);
    }
    const spots = [...new Set([...kept, ...this.spots])];
    for (const spot of spots) {
      const opens = kept.includes(spot) && spot.hidden.filter(Boolean).length >= HIDDEN_SHARE * this.pointsPerBody;
      spot.open = THREE.MathUtils.clamp(spot.open + (opens ? dt : -dt) / OPEN_SECONDS, 0, 1);
    }
    // The bodies' come first, then the one let go last, so where there is no room it is an older one that goes before it has closed.
    const open = spots.filter((spot) => spot.open > 0).slice(0, SPOT_POOL_SIZE);
    this.spots = spots.filter((spot) => kept.includes(spot) || open.includes(spot));
    this.drawSpots(open);
    const reached = new Set(open.length === 0 ? [] : (standing ?? placements()).filter((node) => open.some((spot) => this.reaches(spot, node))));
    for (const node of this.opened.keys()) if (!reached.has(node)) this.close(node);
    for (const node of reached) if (!this.opened.has(node)) this.opened.set(node, this.openMeshes(node));
  }

  /**
   * The draw order of what hangs in the air and writes no depth (a name, a mark, a lamp's halo, a drop's
   * beam), given the `order` it draws at while no spot is open. While one is, all of it draws over the spots,
   * in those orders still, or a wall behind it would be laid over it. What tests depth stays hidden behind
   * the wall all the same.
   */
  overSpots(order: number): number {
    return this.spots.some((spot) => spot.open > 0) ? OVER_SPOTS.from + order * OVER_SPOTS.step : order;
  }

  /** Sets `object`'s draw order for as long as it lives: over the spots while one is open, and under every name either way. */
  readonly hang = (object: THREE.Object3D): void => {
    Object.defineProperty(object, 'renderOrder', { get: () => this.overSpots(0) });
  };

  /** Has the spots open in `mover`, which is drawn in the placement's stead from now, wherever they would in the placement as it stood. */
  carry(node: THREE.Object3D, mover: THREE.Object3D): void {
    this.close(node);
    this.movers.set(node, mover);
  }

  /** Forgets a placement about to go or to take another model, drawn as it was again at once. */
  forget(node: THREE.Object3D): void {
    this.close(node);
    this.occluders.delete(node);
    this.movers.delete(node);
  }

  /** Draws everything as it was again, and casts every ray at the next step. */
  clear(): void {
    for (const node of this.opened.keys()) this.close(node);
    this.spots = [];
    this.due = this.rays;
  }

  /** Compiles the programs a spot draws `models` with, in `scene`'s light, so the first spot compiles nothing mid-fight. The models are left opened. */
  async compile(
    renderer: Pick<THREE.WebGLRenderer, 'compileAsync'>,
    models: readonly THREE.Object3D[],
    camera: THREE.Camera,
    scene: THREE.Scene,
  ): Promise<void> {
    const group = new THREE.Group();
    for (const model of models) {
      this.openMeshes(model);
      group.add(model);
    }
    await renderer.compileAsync(group, camera, scene);
  }

  /** The body's spot, a closed one where it has none yet, moved to where the body is now. */
  private follow({ id, feet, head }: KeptBody): Spot {
    const spot = this.spots.find((each) => each.id === id) ?? {
      id,
      hidden: new Array<boolean>(this.pointsPerBody).fill(false),
      feet: new THREE.Vector3(),
      rise: new THREE.Vector3(),
      open: 0,
    };
    spot.feet.copy(feet);
    spot.rise.subVectors(head, feet);
    return spot;
  }

  private drawSpots(open: readonly Spot[]): void {
    const { spotFeet, spotRise, spotOpen } = this.uniforms;
    for (let index = 0; index < SPOT_POOL_SIZE; index += 1) {
      const spot = open[index];
      spotOpen.value[index] = THREE.MathUtils.smoothstep(spot?.open ?? 0, 0, 1);
      if (spot === undefined) continue;
      spotFeet.value[index]!.copy(spot.feet);
      spotRise.value[index]!.copy(spot.rise);
    }
  }

  /** Whether any of `placements` stands on the ray to `point`. It runs from the camera's side, so it meets the faces the camera sees and passes a one-sided face from behind, as that draws. */
  private hides(placements: readonly THREE.Object3D[], point: THREE.Vector3): boolean {
    const { ray } = this.raycaster;
    ray.origin.copy(point).addScaledVector(TOWARD_CAMERA, REACH_METERS);
    // Every ray runs along the view, so it is one point there, and only what covers that point can be on it.
    const at = onView(point);
    return placements.some((node) => {
      const { sphere, meshes } = this.occluderAt(node);
      if (!ray.intersectsSphere(sphere)) return false;
      const { seen, toward } = this.reachOf(node);
      return seen.containsPoint(at) && toward > towardCamera(point) && this.raycaster.intersectObjects(meshes, false).length > 0;
    });
  }

  /**
   * Whether any of the placement may thin in the spot. Being reached costs three draws more for each of its
   * meshes, so what it covers decides. That is measured by every vertex, so only once its ball comes into the spot.
   */
  private reaches({ feet, rise }: Spot, node: THREE.Object3D): boolean {
    const { sphere } = this.occluderAt(node);
    const offset = this.offset.copy(sphere.center).sub(feet).addScaledVector(rise, -0.5);
    const along = offset.dot(TOWARD_CAMERA);
    const within = sphere.radius + SPOT_METERS.whole + rise.length() / 2;
    if (offset.lengthSq() - along * along >= within * within) return false;
    const { seen, toward, top } = this.reachOf(node);
    const head = this.offset.addVectors(feet, rise);
    return (
      top > feet.y + FLAT_METERS &&
      toward > Math.min(towardCamera(feet), towardCamera(head)) + BEFORE_METERS.from &&
      seen.intersectsBox(new THREE.Box2().setFromPoints([onView(feet), onView(head)]).expandByScalar(SPOT_METERS.whole))
    );
  }

  /** Has the meshes under `node` leave the spots out, and hangs on each the three that draw it in them. */
  private openMeshes(node: THREE.Object3D): OpenedMesh[] {
    const opened: OpenedMesh[] = [];
    for (const mesh of this.occluderAt(this.movers.get(node) ?? node).meshes) {
      const material = materialOf(mesh);
      const { around, overTurf, depth, veil } = this.spotMaterials(material);
      const inSpots = [
        { drawn: overTurf, order: SPOT_ORDER.overTurf },
        { drawn: depth, order: SPOT_ORDER.depth },
        { drawn: veil, order: SPOT_ORDER.veil },
      ].map(({ drawn, order }) => {
        const part = sameShape(mesh, drawn);
        part.receiveShadow = mesh.receiveShadow;
        part.renderOrder = order;
        return part;
      });
      mesh.material = around;
      mesh.add(...inSpots);
      opened.push({ mesh, material, inSpots });
    }
    return opened;
  }

  private close(node: THREE.Object3D): void {
    for (const { mesh, material, inSpots } of this.opened.get(node) ?? []) {
      mesh.material = material;
      mesh.remove(...inSpots);
    }
    this.opened.delete(node);
  }

  private spotMaterials(material: THREE.Material): SpotMaterials {
    return entry(this.materials, material, () => {
      const inSpots = 'left == 1.0';
      // Not transparent, so it draws among the solid things. With `NoBlending` three gives it the depth's program rather than one of its own.
      const overTurf = this.spotMaterial(material, inSpots, false);
      Object.assign(overTurf, {
        blending: THREE.NoBlending,
        colorWrite: false,
        depthWrite: false,
        stencilWrite: true,
        stencilRef: TURF_STENCIL,
        stencilFunc: THREE.EqualStencilFunc,
        stencilZPass: THREE.IncrementStencilOp,
      });
      const besideBlades = { stencilWrite: true, stencilRef: TURF_STENCIL, stencilFunc: THREE.NotEqualStencilFunc };
      const veil = this.spotMaterial(material, inSpots);
      // Both faces of a sheet in one draw: its nearest alone passes the depth drawn before it.
      Object.assign(veil, { ...besideBlades, transparent: true, forceSinglePass: true });
      const depth = this.spotMaterial(material, inSpots, false);
      Object.assign(depth, { ...besideBlades, transparent: true, forceSinglePass: true, colorWrite: false });
      return { around: this.spotMaterial(material, 'left < 1.0'), overTurf, depth, veil };
    });
  }

  /**
   * A copy of `material` that draws nothing where `leavesOut` holds, and the rest as thin as the spots leave
   * it. One not `lit` is for a draw that keeps no color, so it works none out: the light is most of what a
   * first spot waits for as the graphics driver builds its pipelines.
   */
  private spotMaterial(material: THREE.Material, leavesOut: string, lit = true): THREE.Material {
    const copy = material.clone();
    // three's `clone` leaves out the defines a material was given.
    copy.defines = { ...material.defines };
    // One object for both, so a window's glow goes by the hour in a spot too.
    if (material instanceof THREE.MeshStandardMaterial) (copy as THREE.MeshStandardMaterial).emissive = material.emissive;
    copy.onBeforeCompile = (shader, renderer) => {
      material.onBeforeCompile(shader, renderer);
      Object.assign(shader.uniforms, this.uniforms);
      shader.fragmentShader = shader.fragmentShader
        .replace('void main() {', `${SPOT_FUNCTIONS}\nvoid main() {\n\tfloat left = leftBySpots();\n\tif ( ${leavesOut} ) discard;`)
        .replace(
          '#include <alphatest_fragment>',
          `#include <alphatest_fragment>\n\t${lit ? 'diffuseColor.a = left;' : 'gl_FragColor = vec4( 1.0 );\n\treturn;'}`,
        );
    };
    copy.customProgramCacheKey = () => `somnio-spot ${lit ? 'lit' : 'unlit'} ${leavesOut} ${material.customProgramCacheKey()}`;
    return copy;
  }

  /** The placement as an occluder, measured the first time it is asked for, since one never moves once built. */
  private occluderAt(node: THREE.Object3D): Occluder {
    return entry(this.occluders, node, () => {
      // It may be asked for before the world's first render of the placement.
      node.updateWorldMatrix(true, true);
      const meshes: THREE.Mesh[] = [];
      const bounds = new THREE.Box3();
      node.traverse((object) => {
        const mesh = object as THREE.Mesh;
        if (mesh.isMesh !== true || materialOf(mesh).transparent) return;
        meshes.push(mesh);
        if (mesh.geometry.boundingBox === null) mesh.geometry.computeBoundingBox();
        bounds.union(mesh.geometry.boundingBox!.clone().applyMatrix4(mesh.matrixWorld));
      });
      return { sphere: bounds.getBoundingSphere(new THREE.Sphere()), meshes, reach: undefined };
    });
  }

  private reachOf(node: THREE.Object3D): Reach {
    const occluder = this.occluderAt(node);
    occluder.reach ??= reachOf(occluder.meshes);
    return occluder.reach;
  }
}
