/**
 * How a placement gets from one model to another as its movement plays: the bell that swings, the lid
 * that falls back, the rock that comes down. The movement is a model of its own, of many rigid parts,
 * that starts as the first model and ends as the second. Its parts are joined as it loads (`joinParts`),
 * so it costs as few draws as the models it stands between.
 */
import * as THREE from 'three';
import type { Heading, ModelMovement, Point } from '@somnio/core';
import { requireChunkText } from './shaderChunks';

/** Far enough round a movement's origin to hold every part of it all the way. */
const MOVEMENT_BOUNDS = new THREE.Sphere(new THREE.Vector3(0, 1, 0), 6);

/**
 * `model`, its rigid meshes drawn as one skinned mesh for each material, each part's vertices bound to a
 * bone that stands and moves where the part did, under its name, so the model's clip plays as before.
 */
export function joinParts(model: THREE.Object3D): THREE.Object3D {
  const parts: THREE.Mesh<THREE.BufferGeometry, THREE.Material>[] = [];
  model.traverse((object) => {
    if ((object as THREE.Mesh).isMesh) parts.push(object as THREE.Mesh<THREE.BufferGeometry, THREE.Material>);
  });
  const bones = parts.map((part) => {
    const bone = new THREE.Bone();
    bone.name = part.name;
    bone.position.copy(part.position);
    bone.quaternion.copy(part.quaternion);
    bone.scale.copy(part.scale);
    for (const child of [...part.children]) bone.add(child);
    part.parent!.add(bone);
    part.removeFromParent();
    return bone;
  });
  const skeleton = new THREE.Skeleton(
    bones,
    bones.map(() => new THREE.Matrix4()),
  );
  for (const material of new Set(parts.map((part) => part.material))) {
    const geometry = joinedGeometry(parts.flatMap((part, bone) => (part.material === material ? [{ geometry: part.geometry, bone }] : [])));
    const mesh = new THREE.SkinnedMesh(geometry, joinedMaterial(material));
    mesh.bind(skeleton, new THREE.Matrix4());
    // three would skin every vertex to measure it, each time one is first drawn.
    mesh.boundingSphere = MOVEMENT_BOUNDS.clone();
    mesh.frustumCulled = false;
    model.add(mesh);
  }
  return model;
}

/**
 * A copy of `material` that shades a joined part as the rigid one. three turns a skinned normal as it
 * does a point, which tips it over on a part stretched along one axis, such as sand heaping up from flat.
 * The cofactors turn it as the inverse transpose would, and no part flattened to nothing divides by zero.
 */
function joinedMaterial(material: THREE.Material): THREE.Material {
  requireChunkText('skinnormal_vertex', SKINNED_NORMAL);
  const copy = material.clone();
  // three's `clone` leaves out the defines a material was given.
  copy.defines = { ...material.defines };
  copy.onBeforeCompile = (shader, renderer) => {
    material.onBeforeCompile(shader, renderer);
    const chunk = THREE.ShaderChunk.skinnormal_vertex.replace(SKINNED_NORMAL, JOINED_NORMAL);
    shader.vertexShader = shader.vertexShader.replace('#include <skinnormal_vertex>', chunk);
  };
  // A material with a patch of its own, such as the water's, needs a program of its own.
  const patched = Object.hasOwn(material, 'onBeforeCompile') ? ` ${material.customProgramCacheKey()}` : '';
  copy.customProgramCacheKey = () => `somnio-joined-parts${patched}`;
  return copy;
}

const SKINNED_NORMAL = 'objectNormal = vec4( skinMatrix * vec4( objectNormal, 0.0 ) ).xyz;';
const JOINED_NORMAL = `mat3 joined = mat3( skinMatrix );
\tobjectNormal = mat3( cross( joined[ 1 ], joined[ 2 ] ), cross( joined[ 2 ], joined[ 0 ] ), cross( joined[ 0 ], joined[ 1 ] ) ) * objectNormal;`;

function joinedGeometry(parts: readonly { geometry: THREE.BufferGeometry; bone: number }[]): THREE.BufferGeometry {
  const vertices = parts.reduce((sum, { geometry }) => sum + geometry.getAttribute('position').count, 0);
  const joined = new THREE.BufferGeometry();
  for (const [name, { itemSize }] of Object.entries(parts[0]!.geometry.attributes)) {
    const values = new Float32Array(vertices * itemSize);
    let at = 0;
    for (const { geometry } of parts) {
      const attribute = geometry.getAttribute(name);
      for (let vertex = 0; vertex < attribute.count; vertex += 1)
        for (let axis = 0; axis < itemSize; axis += 1) values[at++] = attribute.getComponent(vertex, axis);
    }
    joined.setAttribute(name, new THREE.BufferAttribute(values, itemSize));
  }
  const bones = new Uint16Array(vertices * 4);
  const weights = new Float32Array(vertices * 4);
  const index: number[] = [];
  let first = 0;
  for (const { geometry, bone } of parts) {
    const { count } = geometry.getAttribute('position');
    for (let vertex = first; vertex < first + count; vertex += 1) {
      bones[vertex * 4] = bone;
      weights[vertex * 4] = 1;
    }
    for (let corner = 0; corner < (geometry.index?.count ?? count); corner += 1) index.push(first + (geometry.index?.getX(corner) ?? corner));
    first += count;
  }
  joined.setAttribute('skinIndex', new THREE.BufferAttribute(bones, 4));
  joined.setAttribute('skinWeight', new THREE.BufferAttribute(weights, 4));
  return joined.setIndex(index);
}

/** What a movement goes by where it plays, each as its `turn` asks: the dreamer at the thing, the way a charge ran, or how the rock stands. */
export interface MovementAim {
  /** Where the dreamer stands who handles it. */
  dreamer?: Point;
  /** The heading of the charge that struck it. */
  run?: Heading;
  /** The yaw of the standing rock, in degrees. */
  stands?: number;
}

/** A movement's model as it plays, posed by the seconds since it set out. */
export class Movement {
  readonly node: THREE.Object3D;
  private readonly mixer: THREE.AnimationMixer;
  private readonly action: THREE.AnimationAction;

  /** `model` stands at `at`, turned `yaw` degrees, as the model it starts or ends as does there. */
  constructor(model: THREE.Object3D, clip: THREE.AnimationClip, rule: ModelMovement, at: THREE.Vector3, yaw: number, aim: MovementAim) {
    this.node = model;
    model.position.copy(at);
    model.rotation.y = THREE.MathUtils.degToRad(yaw);
    aimJoints(model, rule, at, yaw, aim);
    this.mixer = new THREE.AnimationMixer(model);
    this.action = this.mixer.clipAction(clip);
    this.action.play();
    this.pose(0);
  }

  pose(seconds: number): void {
    this.action.time = Math.min(seconds, this.action.getClip().duration);
    this.mixer.update(0);
  }
}

/**
 * Turns the joints its clip leaves alone. A `Turn` points its +x at the dreamer or along the charge, and
 * each `Back` under it turns by as much the other way, so what lies there stands as it did. Where the
 * movement goes by how a rock stands, its `Back` turns to that yaw instead. A `Reach` stretches as far as
 * the dreamer's hand is off, and each `ReachBack` under it back again. The joints of a trail share out
 * `trail.share` of the way round to where it lies behind the dreamer.
 */
function aimJoints(model: THREE.Object3D, { turn, trail }: ModelMovement, at: Point, yaw: number, { dreamer, run, stands }: MovementAim): void {
  if (turn === undefined) return;
  const toward = dreamer === undefined ? undefined : { x: dreamer.x - at.x, z: dreamer.z - at.z };
  let turned = 0;
  if (toward !== undefined) turned = THREE.MathUtils.radToDeg(Math.atan2(-toward.z, toward.x)) - yaw;
  // A heading of 90 runs along +x.
  else if (run !== undefined) turned = run - 90 - yaw;
  const back = turn === 'stands' ? (stands ?? yaw) - yaw : -turned;
  const reach = toward === undefined ? 1 : Math.max(LEAST_REACH_METERS, Math.hypot(toward.x, toward.z) - HAND_METERS);
  const round = trail === undefined ? 0 : wrapped(turned + 180 - trail.bearing);
  model.traverse((joint) => {
    const [, name, link] = /^(Turn(?![a-z])|Back|ReachBack|Reach|Trail)(\d*)/i.exec(joint.name) ?? [];
    if (name === 'Turn') joint.rotation.y = THREE.MathUtils.degToRad(turned);
    else if (name === 'Back') joint.rotation.y = THREE.MathUtils.degToRad(back);
    else if (name === 'Reach') joint.scale.setScalar(reach);
    else if (name === 'ReachBack') joint.scale.setScalar(1 / reach);
    else if (name === 'Trail' && trail !== undefined) joint.rotation.y = THREE.MathUtils.degToRad((round * trail.share * Number(link)) / trail.steps);
  });
}

/** How far before their middle a dreamer's hand takes hold, and the least a reach shrinks to. */
const HAND_METERS = 0.25;
const LEAST_REACH_METERS = 0.2;

/** `degrees` as the shorter way round, from -180 up to 180. */
function wrapped(degrees: number): number {
  return THREE.MathUtils.euclideanModulo(degrees + 180, 360) - 180;
}

/** How bright the flame of the movement burns `seconds` after it set out, 1 its usual. */
export function flameLevel({ light = [] }: ModelMovement, seconds: number): number {
  const next = light.findIndex(([at]) => at > seconds);
  if (next === -1) return light.at(-1)?.[1] ?? 1;
  const [[from, before], [to, after]] = [light[next - 1] ?? light[next]!, light[next]!];
  return to === from ? after : THREE.MathUtils.mapLinear(seconds, from, to, before, after);
}
