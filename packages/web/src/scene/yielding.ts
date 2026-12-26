/**
 * How a plant placed as a model gives way to a body, as the turf does. The spring leans the points of one
 * grid under every such plant (`Scatter.plants`), and this texture carries their lean to the plants' own
 * vertices, which tilt about the ground a stem or a leaf at a time (`stemPoints`). So a clump parts round a
 * leg, and however many plants stand there it costs no draw, no uniform of a plant's own, and a
 * texture's upload only in a frame something leans.
 */
import * as THREE from 'three';
import { glslFloat } from './glsl';
import type { GrassBatch, GrassSpring } from './grassSpring';
import { FLAT_TILT } from './grassSpring';
import { YIELD_CELL_METERS } from './scatter';

/** The field's side in points. It repeats past that, 51 m on, further than any view is wide, so no other plant in view reads the same point. */
const SIDE = 256;
/** What a byte reads as upright, and how many of them lean a radian. */
const UPRIGHT = 128;
const PER_RADIAN = 127 / FLAT_TILT;

let texture: THREE.DataTexture | undefined;

/** Shared by every plant's material and never freed, as the noise's lattice is. */
function yieldTexture(): THREE.DataTexture {
  if (texture === undefined) {
    texture = new THREE.DataTexture(new Uint8Array(SIDE * SIDE * 2).fill(UPRIGHT), SIDE, SIDE, THREE.RGFormat, THREE.UnsignedByteType);
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.magFilter = texture.minFilter = THREE.LinearFilter;
    texture.needsUpdate = true;
  }
  return texture;
}

/** Writes how the plants' points lean now, and every other point upright. */
export function writeYield(spring: GrassSpring, batches: Iterable<GrassBatch>): void {
  const field = yieldTexture();
  const bytes = field.image.data as Uint8Array;
  bytes.fill(UPRIGHT);
  const placeOf = (meters: number): number => ((Math.round(meters / YIELD_CELL_METERS) % SIDE) + SIDE) % SIDE;
  for (const batch of batches) {
    for (const point of spring.leaningOf(batch)) {
      const at = (placeOf(batch.roots[point * 2 + 1]!) * SIDE + placeOf(batch.roots[point * 2]!)) * 2;
      bytes[at] = Math.round(UPRIGHT + batch.tilts[point * 2]! * PER_RADIAN);
      bytes[at + 1] = Math.round(UPRIGHT + batch.tilts[point * 2 + 1]! * PER_RADIAN);
    }
  }
  field.needsUpdate = true;
}

/** Tilts a vertex about the ground under it, rather than shearing it, so a stem keeps its length, as the turf's blades do (`turf.ts`). */
const YIELD_VERTEX = /* glsl */ `
vec4 mvPosition = modelMatrix * vec4( transformed, 1.0 );
float yieldFoot = ( modelMatrix * vec4( transformed.x, uYieldFoot, transformed.z, 1.0 ) ).y;
float yieldHeight = max( mvPosition.y - yieldFoot, 0.0 );
vec2 yieldAt = ( modelMatrix * vec4( aYieldAt.x, uYieldFoot, aYieldAt.y, 1.0 ) ).xz;
vec2 yieldTilt = ( texture2D( uYield, ( yieldAt / ${glslFloat(YIELD_CELL_METERS)} + 0.5 ) / ${glslFloat(SIDE)} ).rg * 255.0 - ${glslFloat(UPRIGHT)} ) / ${glslFloat(PER_RADIAN)} * uYieldShare;
float yieldAngle = length( yieldTilt );
if ( yieldAngle > 0.003 ) {
	mvPosition.xz += yieldTilt / yieldAngle * yieldHeight * sin( yieldAngle );
	mvPosition.y = yieldFoot + yieldHeight * cos( yieldAngle );
}
mvPosition = viewMatrix * mvPosition;
gl_Position = projectionMatrix * mvPosition;
`;

/** Vertices this near each other, in meters, are one, and a part whose lowest is this near the ground grows from it. */
const WELD = 0.001;
const GROUNDED = 0.05;

/**
 * Where each vertex reads its lean, an x and a z each: one point for all of a stem or a leaf, so it leans
 * whole and no blossom is drawn out between two leans. The parts are what the triangles join. One that
 * hangs in the air, as a blossom does, goes with the grounded part nearest its lowest point. A part reads
 * halfway from its root to its middle, so a frond gives way to a body that stands on it.
 */
export function stemPoints(geometry: THREE.BufferGeometry): Float32Array {
  const positions = geometry.getAttribute('position');
  const [xs, ys, zs] = [0, 1, 2].map((axis) => Float32Array.from({ length: positions.count }, (_, vertex) => positions.getComponent(vertex, axis))) as Axes;
  const parts = joinedParts(geometry, [xs, ys, zs]).map((vertices) => {
    const root = vertices.reduce((low, vertex) => (ys[vertex]! < ys[low]! ? vertex : low));
    const mean = (along: Float32Array): number => vertices.reduce((sum, vertex) => sum + along[vertex]!, 0) / vertices.length;
    return { vertices, root, reads: [(xs[root]! + mean(xs)) / 2, (zs[root]! + mean(zs)) / 2] as const };
  });
  const foot = ys.reduce((low, y) => Math.min(low, y), Infinity);
  const grown = parts.filter(({ root }) => ys[root]! - foot < GROUNDED);
  const points = new Float32Array(positions.count * 2);
  for (const part of parts) {
    let bears = part;
    let nearest = ys[part.root]! - foot < GROUNDED ? 0 : Infinity;
    for (const stem of nearest === 0 ? [] : grown) {
      for (const vertex of stem.vertices) {
        const meters = (xs[vertex]! - xs[part.root]!) ** 2 + (ys[vertex]! - ys[part.root]!) ** 2 + (zs[vertex]! - zs[part.root]!) ** 2;
        if (meters < nearest) [bears, nearest] = [stem, meters];
      }
    }
    for (const vertex of part.vertices) points.set(bears.reads, vertex * 2);
  }
  return points;
}

/** The vertices' positions, an axis each. */
type Axes = [Float32Array, Float32Array, Float32Array];

/** The vertices of each part of a geometry that triangles or a shared place join. */
function joinedParts(geometry: THREE.BufferGeometry, [xs, ys, zs]: Axes): number[][] {
  const joined = Uint32Array.from(xs, (_, vertex) => vertex);
  const partOf = (vertex: number): number => {
    let part = vertex;
    while (joined[part] !== part) part = joined[part] = joined[joined[part]!]!;
    return part;
  };
  const join = (one: number, other: number): void => {
    joined[partOf(one)] = partOf(other);
  };
  const welded = new Map<string, number>();
  xs.forEach((x, vertex) => {
    const key = `${Math.round(x / WELD)} ${Math.round(ys[vertex]! / WELD)} ${Math.round(zs[vertex]! / WELD)}`;
    const first = welded.get(key);
    if (first === undefined) welded.set(key, vertex);
    else join(vertex, first);
  });
  const corner = (at: number): number => geometry.index?.getX(at) ?? at;
  for (let at = 0; at < (geometry.index?.count ?? xs.length); at += 3) {
    join(corner(at + 1), corner(at));
    join(corner(at + 2), corner(at));
  }
  const parts = new Map<number, number[]>();
  xs.forEach((_, vertex) => {
    const part = partOf(vertex);
    const vertices = parts.get(part);
    if (vertices === undefined) parts.set(part, [vertex]);
    else vertices.push(vertex);
  });
  return [...parts.values()];
}

/** Has a model's plants lean away from a body by `share` of what turf does. The program is one for all of them. */
export function yieldsBy(model: THREE.Object3D, share: number): void {
  model.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (mesh.isMesh !== true) return;
    mesh.geometry.computeBoundingBox();
    mesh.geometry.setAttribute('aYieldAt', new THREE.BufferAttribute(stemPoints(mesh.geometry), 2));
    const foot = mesh.geometry.boundingBox!.min.y;
    for (const material of [mesh.material].flat()) {
      material.onBeforeCompile = (shader) => {
        shader.uniforms['uYield'] = { value: yieldTexture() };
        shader.uniforms['uYieldShare'] = { value: share };
        shader.uniforms['uYieldFoot'] = { value: foot };
        shader.vertexShader = `attribute vec2 aYieldAt;\nuniform sampler2D uYield;\nuniform float uYieldShare;\nuniform float uYieldFoot;\n${shader.vertexShader.replace('#include <project_vertex>', YIELD_VERTEX)}`;
      };
      material.customProgramCacheKey = () => 'somnio-yields';
    }
  });
}
