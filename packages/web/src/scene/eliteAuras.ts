/**
 * The auras round the elites in view: a soft column of light round each body in its trait's color. It is
 * brightest just over the feet and gone at its foot, above the head, and to either side, so no edge of it
 * shows on any ground. It hangs beside the body's model holder, under its jolt, so it moves and staggers
 * with the body. No portrait shows it, since a portrait draws the model holder's layer alone.
 *
 * Every elite has one, however many the lands around hold, since the renderer draws those in view alone.
 * All draw one geometry with one of two materials that differ only in color, compiled in the scene's
 * prewarm, and none adds a light. They breathe slowly together, held steady under reduced motion.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { EliteTraitId } from '@somnio/core';
import { lightMaterial, whiteTexture } from './lightMaterials';

/** The name every aura mesh carries. */
export const ELITE_AURA_NAME = 'somnio-elite-aura';

/** Each trait's color: Stony a warm sandstone, Shielded a cold glint of ice. */
export const ELITE_TRAIT_COLORS: Readonly<Record<EliteTraitId, number>> = { stony: 0xd9aa6a, shielded: 0x86d4ff };

/** How far past the body's radius the column stands, and how tall it rises. */
const AURA_PADDING = 0.14;
const AURA_HEIGHT = 1.6;
const AURA_OPACITY = 0.68;
/** The share of its height the light takes to rise from none at the foot. */
const AURA_FOOT = 0.24;
/** The radius of the pool of light on the ground, times the column's, and how high over the ground it lies, as a share of the column's height. */
const AURA_POOL = { reach: 1.35, lift: 0.06 };
/** How long the auras take to brighten and dim again, and how far they dim. */
export const AURA_PULSE_SECONDS = 3.2;
const AURA_PULSE_DEPTH = 0.3;

export class EliteAuras {
  private readonly reducedMotion: boolean;
  private readonly geometry = auraGeometry();
  private readonly materials: Record<EliteTraitId, THREE.MeshBasicMaterial>;
  /** The aura each elite wears, by its entity id. */
  private readonly worn = new Map<string, THREE.Mesh>();

  constructor(reducedMotion: boolean) {
    this.reducedMotion = reducedMotion;
    const rising = whiteTexture(4, 64, (_, v) => THREE.MathUtils.smoothstep(v, 0, AURA_FOOT) * (1 - v) ** 1.6);
    const material = (color: number): THREE.MeshBasicMaterial =>
      softToTheSides(Object.assign(lightMaterial(rising, color, AURA_OPACITY), { side: THREE.DoubleSide }));
    this.materials = { stony: material(ELITE_TRAIT_COLORS.stony), shielded: material(ELITE_TRAIT_COLORS.shielded) };
  }

  /** Hangs an aura in the color of the elite's trait under `jolt`, as wide as its body; an entity with no trait wears none. */
  show(entityId: string, jolt: THREE.Object3D, radius: number, trait: EliteTraitId | undefined): void {
    if (trait === undefined) {
      this.forget(entityId);
      return;
    }
    const aura = this.worn.get(entityId) ?? new THREE.Mesh(this.geometry);
    this.worn.set(entityId, aura);
    aura.name = ELITE_AURA_NAME;
    aura.material = this.materials[trait];
    aura.scale.set(radius + AURA_PADDING, AURA_HEIGHT, radius + AURA_PADDING);
    jolt.add(aura);
  }

  forget(entityId: string): void {
    this.worn.get(entityId)?.removeFromParent();
    this.worn.delete(entityId);
  }

  clear(): void {
    for (const entityId of [...this.worn.keys()]) this.forget(entityId);
  }

  /** Breathes every aura on the scene's clock, each standing as tall as its elite is there to see, from 0 for one that lies hidden to 1. */
  tick(clock: number, shown: (entityId: string) => number): void {
    for (const [entityId, aura] of this.worn) {
      const share = shown(entityId);
      aura.visible = share > 0;
      aura.scale.y = AURA_HEIGHT * share;
    }
    const dim = this.reducedMotion ? 0 : (AURA_PULSE_DEPTH * (1 - Math.cos((clock / AURA_PULSE_SECONDS) * Math.PI * 2))) / 2;
    for (const material of Object.values(this.materials)) material.opacity = AURA_OPACITY * (1 - dim);
  }

  /** Compiles the auras' program, so the first elite compiles nothing. */
  async compile(renderer: Pick<THREE.WebGLRenderer, 'compileAsync'>, camera: THREE.Camera, scene: THREE.Scene): Promise<void> {
    const group = new THREE.Group();
    group.add(...Object.values(this.materials).map((material) => new THREE.Mesh(this.geometry, material)));
    await renderer.compileAsync(group, camera, scene);
  }
}

/** An open column of radius 1 and height 1, standing on its foot in a pool of light that runs out from its middle as the column does toward its top. */
function auraGeometry(): THREE.BufferGeometry {
  const column = new THREE.CylinderGeometry(1, 1, 1, 24, 1, true).translate(0, 0.5, 0);
  const pool = new THREE.CircleGeometry(AURA_POOL.reach, 24).rotateX(-Math.PI / 2).translate(0, AURA_POOL.lift, 0);
  const { position, uv } = pool.attributes as { position: THREE.BufferAttribute; uv: THREE.BufferAttribute };
  for (let index = 0; index < uv.count; index += 1) {
    const out = Math.hypot(position.getX(index), position.getZ(index)) / AURA_POOL.reach;
    uv.setXY(index, 0.5, THREE.MathUtils.lerp(AURA_FOOT, 1, out));
  }
  return mergeGeometries([column, pool]);
}

/**
 * Has the column fade to nothing toward its sides as the camera sees them, where its wall turns edge on,
 * whose outline would else be cut hard on a bright ground.
 */
function softToTheSides(material: THREE.MeshBasicMaterial): THREE.MeshBasicMaterial {
  material.onBeforeCompile = (shader) => {
    const placed = shader.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n\tvAcross = normalize( normalMatrix * normal ).x;');
    shader.vertexShader = `varying float vAcross;\n${placed}`;
    const softened = '#include <map_fragment>\n\tdiffuseColor.a *= pow( max( 0.0, 1.0 - vAcross * vAcross ), 1.2 );';
    shader.fragmentShader = `varying float vAcross;\n${shader.fragmentShader.replace('#include <map_fragment>', softened)}`;
  };
  material.customProgramCacheKey = () => 'somnio-elite-aura';
  return material;
}
