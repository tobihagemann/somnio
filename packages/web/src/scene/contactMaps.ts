/**
 * What stands on a sector's ground, seen from above, for the ground and what grows on it to darken
 * and part round: each sector's map holds how near and how high its placements stand. A map is drawn
 * again only as what stands there changes, and no pixel is ever read back.
 */
import * as THREE from 'three';
import { widenedRect } from '@somnio/core';
import type { Rect } from '@somnio/core';
import { glslFloat } from './glsl';
import { TURF_REACH } from './scatter';

/** How far past its sector's rect a map reaches, further than its blur does, so two sectors shade alike along their border. */
const MARGIN_METERS = 1.5;
const TEXELS_PER_METER = 17.5;
/** The most texels a map takes a side, first reached by a sector 114 m a side, since the editor allows sectors of 512 m. */
const MAX_TEXELS = 2048;
/** How high over the ground a placement still counts. */
const REACH_METERS = 0.62;
/** The heights a placement's shade rises from none to whole between. */
const SHADE_METERS = [0.02, 0.28] as const;
/** How high something may lie over the ground and still leave nothing room to grow under it. Counted from below the ground up, since a rock's middle has only its underside near the ground. */
const LYING_METERS = 0.17;
/**
 * How high the top side of something solid may stand and still leave nothing room to grow under it: as
 * high as a blade reaches. It counts where nothing faces down below it, of this model or of another that
 * reaches in under it. The ground inside the sloping foot of a wall or a cliff has no such underside over
 * it, and blades there would show their tips through the slope, while under a crown hanging clear of the
 * ground turf goes on.
 */
const SOLID_TOP_METERS = TURF_REACH.height;
/** The two blurs' standard deviations, and how far apart and how many samples to each side they are taken. In meters, so a map drawn coarser blurs as wide. */
const BLUR = { tight: 0.14, wide: 0.44, step: 1 / TEXELS_PER_METER, samples: 20 };
/** How far below the ground a placement is still seen, deeper than any reaches. */
const DEPTH_METERS = 50;

/** How low something stands, from 1 on the ground down to 0 at the reach, so the lowest wins where the brighter value does. */
const lowness = (height: string): string => `clamp( 1.0 - ${height} / ${glslFloat(REACH_METERS)}, 0.0, 1.0 )`;

/** Each vertex in the world, as its instance stands or as its bone poses it. */
const STANDING_VERTEX = /* glsl */ `
varying float vHeight;
#include <skinning_pars_vertex>
void main() {
	vec3 transformed = position;
	#include <skinbase_vertex>
	#include <skinning_vertex>
	#ifdef USE_INSTANCING
		vec4 at = instanceMatrix * vec4( transformed, 1.0 );
	#else
		vec4 at = modelMatrix * vec4( transformed, 1.0 );
	#endif
	vHeight = at.y;
	gl_Position = projectionMatrix * viewMatrix * at;
}`;

/**
 * The shade in red, and how low an underside stands in green. In blue, how low a top side stands, where it
 * is low enough to count as lying on the ground.
 */
const STANDING_FRAGMENT = /* glsl */ `
varying float vHeight;
uniform float topLying;
void main() {
	float shade = smoothstep( ${SHADE_METERS.map(glslFloat).join(', ')}, vHeight );
	float low = ${lowness('vHeight')};
	gl_FragColor = vec4( shade, gl_FrontFacing ? 0.0 : low, gl_FrontFacing && vHeight < topLying ? low : 0.0, 1.0 );
}`;

const BLUR_FRAGMENT = /* glsl */ `
varying vec2 vUv;
uniform sampler2D map;
uniform vec2 stride;
// Whether the map is as the placements were drawn into it, and not half blurred.
uniform bool standing;
void main() {
	vec2 sum = vec2( 0.0 );
	vec2 weights = vec2( 0.0 );
	for ( int k = - ${BLUR.samples}; k <= ${BLUR.samples}; k ++ ) {
		float away = float( k ) * ${glslFloat(BLUR.step)};
		vec2 weight = exp( - away * away / vec2( ${glslFloat(2 * BLUR.tight ** 2)}, ${glslFloat(2 * BLUR.wide ** 2)} ) );
		vec4 there = texture2D( map, vUv + float( k ) * stride );
		sum += weight * ( standing ? there.rr : there.rg );
		weights += weight;
	}
	vec4 here = texture2D( map, vUv );
	bool lies = max( here.g, here.b ) > ${lowness(glslFloat(LYING_METERS))} || here.b > here.g;
	gl_FragColor = vec4( sum / weights, standing ? float( lies ) : here.b, 1.0 );
}`;

/** The map of a sector whose first is still to be drawn. */
const NOTHING_STANDING = new THREE.DataTexture(new Uint8Array(4), 1, 1);
NOTHING_STANDING.needsUpdate = true;

/** What the map of a sector over `rect` covers. */
export function contactRect(rect: Rect): Rect {
  return widenedRect(rect, MARGIN_METERS);
}

/** What stands on the ground, and whether it is solid, as what blocks or carries a dreamer is, rather than leaves that turf may stand among. */
export interface Standing {
  node: THREE.Object3D;
  solid: boolean;
}

/** What `ContactMaps` compiles with: a program is keyed by the target bound as it compiles. */
export type ContactCompiler = Pick<THREE.WebGLRenderer, 'compileAsync' | 'getRenderTarget' | 'setRenderTarget'>;

/**
 * A sector's contact map, as the uniforms its ground reads. The map holds the tight shade in red, the
 * wide in green, and, unblurred, whether something lies on the ground in blue, with north at `v` 1. It
 * is an empty one until the first is drawn. The rect is the corner of what it covers, then its size.
 */
export class SectorContacts {
  readonly map: THREE.IUniform<THREE.Texture> = { value: NOTHING_STANDING };
  readonly rect: THREE.IUniform<THREE.Vector4> = { value: new THREE.Vector4(0, 0, 1, 1) };
  private target: THREE.WebGLRenderTarget | undefined;

  /** The target a map over `covered` is drawn into, which the uniforms name from now. */
  cover(covered: Rect): THREE.WebGLRenderTarget {
    const [width, height] = [texels(covered.width), texels(covered.depth)];
    this.target ??= contactTarget();
    this.target.setSize(width, height);
    this.map.value = this.target.texture;
    this.rect.value.set(covered.x, covered.z, covered.width, covered.depth);
    return this.target;
  }

  dispose(): void {
    this.target?.dispose();
  }
}

/**
 * Draws the sectors' contact maps, from above and into targets of their own: every placement low
 * enough, the brighter value winning wherever two overlap, then two blur passes. The placements are
 * drawn in a scene of this class's own, so nothing else in the world can get into a map, and a rigid
 * mesh of a model is one draw however often the model stands.
 */
export class ContactMaps {
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.OrthographicCamera();
  /** One program for both, which differ in a uniform alone. */
  private readonly standing = { solid: standingMaterial(SOLID_TOP_METERS), leafy: standingMaterial(LYING_METERS) };
  private readonly blur = new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: { map: { value: null }, stride: { value: new THREE.Vector2() }, standing: { value: true } },
    vertexShader: 'varying vec2 vUv;\nvoid main() {\n\tvUv = uv;\n\tgl_Position = vec4( position.xy, 0.0, 1.0 );\n}',
    fragmentShader: BLUR_FRAGMENT,
  });
  private readonly screen = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.blur);
  /** Holds a map between its two blur passes, and nothing between two maps. */
  private readonly halfBlurred = contactTarget();
  private readonly area = new THREE.Box3();
  private readonly bounds = new THREE.Box3();

  constructor() {
    this.screen.frustumCulled = false;
    // Looks straight down with north up. What stands too high to count lies behind it.
    this.camera.near = 0;
    this.camera.far = REACH_METERS + DEPTH_METERS;
    this.camera.up.set(0, 0, -1);
  }

  /** Compiles every program as `draw` draws with it: in a scene without lights or a fog, instanced or on bones, and into a target. */
  async compile(renderer: ContactCompiler): Promise<void> {
    const samples = new THREE.Group();
    samples.add(
      new THREE.InstancedMesh(this.screen.geometry, this.standing.solid, 1),
      new THREE.SkinnedMesh(this.screen.geometry, this.standing.solid),
      new THREE.Mesh(this.screen.geometry, this.blur),
    );
    const target = renderer.getRenderTarget();
    renderer.setRenderTarget(this.halfBlurred);
    const compiled = renderer.compileAsync(samples, this.camera, this.scene);
    renderer.setRenderTarget(target);
    await compiled;
  }

  /** Draws the map over `covered` (`contactRect`), in which `placements` may stand. */
  draw(renderer: THREE.WebGLRenderer, contacts: SectorContacts, covered: Rect, placements: Iterable<Standing>): void {
    const map = contacts.cover(covered);
    this.halfBlurred.setSize(map.width, map.height);
    this.aim(covered);
    const meshes = this.standingIn(covered, placements);
    if (meshes.length > 0) this.scene.add(...meshes);
    const target = renderer.getRenderTarget();
    const face = renderer.getActiveCubeFace();
    const level = renderer.getActiveMipmapLevel();
    renderer.setRenderTarget(map);
    renderer.render(this.scene, this.camera);
    this.blurInto(renderer, map, this.halfBlurred, BLUR.step / covered.width, 0);
    this.blurInto(renderer, this.halfBlurred, map, 0, BLUR.step / covered.depth);
    renderer.setRenderTarget(target, face, level);
    for (const mesh of meshes) {
      mesh.removeFromParent();
      if (mesh instanceof THREE.InstancedMesh) mesh.dispose();
    }
    this.halfBlurred.dispose();
  }

  private blurInto(renderer: THREE.WebGLRenderer, from: THREE.WebGLRenderTarget, into: THREE.WebGLRenderTarget, across: number, up: number): void {
    this.blur.uniforms['map']!.value = from.texture;
    this.blur.uniforms['standing']!.value = from !== this.halfBlurred;
    (this.blur.uniforms['stride']!.value as THREE.Vector2).set(across, up);
    renderer.setRenderTarget(into);
    renderer.render(this.screen, this.camera);
  }

  private aim({ x, z, width, depth }: Rect): void {
    const { camera } = this;
    camera.right = width / 2;
    camera.left = -camera.right;
    camera.top = depth / 2;
    camera.bottom = -camera.top;
    camera.updateProjectionMatrix();
    camera.position.set(x + width / 2, REACH_METERS, z + depth / 2);
    camera.lookAt(camera.position.x, 0, camera.position.z);
  }

  /**
   * Each mesh of the placements that reaches low enough over `covered`, one instanced mesh for all that share
   * a geometry. A mesh on bones is drawn as it is posed, on its own and wherever it stands.
   */
  private standingIn(covered: Rect, placements: Iterable<Standing>): THREE.Mesh[] {
    this.area.min.set(covered.x, -Infinity, covered.z);
    this.area.max.set(covered.x + covered.width, REACH_METERS, covered.z + covered.depth);
    const matrices = new Map<THREE.BufferGeometry, { solid: boolean; placed: THREE.Matrix4[] }>();
    const posed: THREE.SkinnedMesh[] = [];
    for (const { node, solid } of placements) {
      // The map may be drawn before the world's first render of a placement, or in a drag that has just moved it.
      node.updateWorldMatrix(true, true);
      node.traverse((object) => {
        const { isMesh, geometry, matrixWorld } = object as THREE.Mesh;
        if (isMesh !== true) return;
        if (object instanceof THREE.SkinnedMesh) {
          const mesh = new THREE.SkinnedMesh(geometry, solid ? this.standing.solid : this.standing.leafy);
          mesh.bind(object.skeleton, object.bindMatrix);
          mesh.frustumCulled = false;
          posed.push(mesh);
          return;
        }
        if (geometry.boundingBox === null) geometry.computeBoundingBox();
        if (!this.bounds.copy(geometry.boundingBox!).applyMatrix4(matrixWorld).intersectsBox(this.area)) return;
        const known = matrices.get(geometry);
        if (known === undefined) matrices.set(geometry, { solid, placed: [matrixWorld] });
        else known.placed.push(matrixWorld);
      });
    }
    const instanced = [...matrices].map(([geometry, { solid, placed }]) => {
      const mesh = new THREE.InstancedMesh(geometry, solid ? this.standing.solid : this.standing.leafy, placed.length);
      placed.forEach((matrix, index) => mesh.setMatrixAt(index, matrix));
      mesh.frustumCulled = false;
      return mesh;
    });
    return [...instanced, ...posed];
  }
}

/** Draws how high a placement stands. Its top side may count as lying on the ground under `topLying` meters. */
function standingMaterial(topLying: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    depthTest: false,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendEquation: THREE.MaxEquation,
    uniforms: { topLying: { value: topLying } },
    vertexShader: STANDING_VERTEX,
    fragmentShader: STANDING_FRAGMENT,
  });
}

function texels(meters: number): number {
  return Math.min(MAX_TEXELS, Math.round(meters * TEXELS_PER_METER));
}

function contactTarget(): THREE.WebGLRenderTarget {
  return new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
}
