import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { GROUND_GLSL_FUNCTIONS, GROUND_LATTICE_CELLS, POUR_CELLS, waterFlow } from '@/scene/groundMaterials';
import { MODEL_WATER_FLOW, drawWater } from '@/scene/modelWater';
import { joinParts } from '@/scene/movements';
import { enableShadows } from '@/scene/sunSnapshots';

/** A model of a stone rim and the water in it, as the pack names them. */
function basin(stem: string, liquid = 'Water'): THREE.Group {
  const model = new THREE.Group();
  for (const name of [`${stem}Clay`, liquid]) {
    const geometry = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(12).fill(0.5), 3));
    const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ name, vertexColors: true }));
    mesh.name = name;
    model.add(mesh);
  }
  return model;
}

const materials = (model: THREE.Object3D): THREE.Material[] => model.children.map((child) => (child as THREE.Mesh).material as THREE.Material);

/** The material's shaders as three hands them over to be patched. */
function patched(material: THREE.Material): THREE.WebGLProgramParametersWithUniforms {
  const { uniforms, vertexShader, fragmentShader } = THREE.ShaderLib.standard;
  const shader = { uniforms: THREE.UniformsUtils.clone(uniforms), vertexShader, fragmentShader } as THREE.WebGLProgramParametersWithUniforms;
  material.onBeforeCompile(shader, undefined as unknown as THREE.WebGLRenderer);
  return shader;
}

describe("a model's water", () => {
  it('is drawn with one material whatever the model, and the rest of it as it came', () => {
    const [spring, trough] = [basin('Spring'), basin('Trough')];
    const clay = materials(spring)[0];
    drawWater(spring);
    drawWater(trough);
    expect(materials(spring)[0]).toBe(clay);
    expect(materials(spring)[1]).toBe(materials(trough)[1]);
    expect(materials(spring)[1]!.customProgramCacheKey()).toBe('somnio-model-water');
  });

  it("is the floors' own, moved on by the clock the scene brings on, stirring or running as its colors say", () => {
    const model = basin('Spring');
    drawWater(model);
    const { uniforms, vertexShader, fragmentShader } = patched(materials(model)[1]!);
    expect(uniforms['uGroundFlow']).toBe(MODEL_WATER_FLOW);
    expect(vertexShader).toContain('vWaterRun');
    for (const drawn of ['groundStill(', 'groundRunning(', 'float roughnessFactor = water.roughness;', 'water.slope.x'])
      expect(fragmentShader).toContain(drawn);
    expect(fragmentShader).not.toContain('#include <color_fragment>');
  });

  it("still moves with a movement's parts, in a program of its own", () => {
    const model = basin('Sluice');
    drawWater(model);
    const [, whole] = materials(model);
    const joined = joinParts(model).children.filter((child) => (child as THREE.SkinnedMesh).isSkinnedMesh) as THREE.SkinnedMesh[];
    const [stone, water] = joined.map(({ material }) => material as THREE.Material);
    expect(stone!.customProgramCacheKey()).toBe('somnio-joined-parts');
    expect(water!.customProgramCacheKey()).toBe('somnio-joined-parts somnio-model-water');
    const { vertexShader, fragmentShader } = patched(water!);
    expect(vertexShader).toContain('mat3 joined = mat3( skinMatrix );');
    expect(fragmentShader).toContain('groundRunning(');
    // The world's look goes by these, taking the ground's own shade and noise from what defines `LOOK_GROUND`.
    expect(whole!.defines).toHaveProperty('LOOK_GROUND');
    expect(water!.defines).toEqual(whole!.defines);
  });

  it('pours by one program whatever pours, each liquid in colors of its own', () => {
    const poured = ['Falling', 'Meltwater', 'Ale'].map((liquid) => {
      const model = basin('Spout', liquid);
      drawWater(model);
      return materials(model)[1]!;
    });
    expect(new Set(poured.map((material) => material.customProgramCacheKey()))).toEqual(new Set(['somnio-model-pouring']));
    const palettes = poured.map((material) => JSON.stringify(patched(material).uniforms['uWaterPalette']!.value));
    expect(new Set(palettes).size).toBe(poured.length);
    // What it has broken up into is cut out of it, not faded, so it needs no sorting among what is see-through.
    for (const material of poured) expect(material.transparent).toBe(false);
    // The page behind the canvas would shine through its smoothed edges if they wrote their alpha.
    for (const material of poured) expect(material).toMatchObject({ alphaToCoverage: true, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
    expect(patched(poured[0]!).fragmentShader).toContain('discard;');
  });

  it('pours on by the clock, wrapping where every layer of it repeats', () => {
    const model = basin('Spout', 'Falling');
    drawWater(model);
    const { uniforms, fragmentShader } = patched(materials(model)[1]!);
    expect(uniforms['uGroundFlow']).toBe(MODEL_WATER_FLOW);
    const last = waterFlow(0).length - 1;
    expect(fragmentShader).toContain(`uGroundFlow[${last}]`);
    expect(waterFlow(1)[last]).toBeCloseTo(POUR_CELLS, 9);
    expect(waterFlow(GROUND_LATTICE_CELLS / POUR_CELLS)[last]).toBeCloseTo(0, 6);
    // A layer that ran at a broken share of the clock would jump at the wrap.
    const paces = [...fragmentShader.matchAll(/([\d.]+) \* since/g)].map(([, pace]) => Number(pace));
    expect(paces.length).toBeGreaterThan(0);
    expect(paces.filter((pace) => !Number.isInteger(pace))).toEqual([]);
  });

  it('casts a shadow from the basin, and none from what pours', () => {
    const model = basin('Spout', 'Falling');
    drawWater(model);
    enableShadows(model, 1);
    const casts = Object.fromEntries(
      (model.children as THREE.Mesh<THREE.BufferGeometry, THREE.Material>[]).map((mesh) => [mesh.material.name, mesh.castShadow]),
    );
    expect(casts).toEqual({ SpoutClay: true, Falling: false });
  });

  it('keeps every shader free of a choice between two surfaces, which WebGL refuses', () => {
    expect(GROUND_GLSL_FUNCTIONS).not.toMatch(/\?\s*GroundSurface\(/);
  });
});
