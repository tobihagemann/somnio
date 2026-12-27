import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ClientWorld } from '@/client';
import { noiseHashGLSL, waterFlow } from '@/scene/groundMaterials';
import { guardDirectLights } from '@/scene/lightGuard';
import { prototypeMeshesOf } from '@/scene/modelAssets';
import { smoothShadowEdges } from '@/scene/shadowEdges';
import { LOOK_REACH, LookClock, installWorldLook } from '@/scene/worldLook';
import { WorldScene, createWorldRenderer } from '@/scene/worldScene';
import type { ModelRegistry } from '@somnio/core';
import { TEST_REGISTRY, interiorSector, outdoorSector } from '../../core/test/support/worldFixture.ts';
import { stubModelAssets } from './helpers/modelAssets';
import { patchedShader } from './helpers/patchedShader';
import { recordingRenderer } from './helpers/recordingRenderer';
import { clientEntity } from './helpers/worldFixture';

const CHUNKS = THREE.ShaderChunk as Record<string, string>;
/** The chunks as three ships them, read before any test patches them. */
const SHIPPED = { ...CHUNKS };

/** Every patch of three's chunks, in the order a renderer is made with. */
function patchChunks(): void {
  guardDirectLights();
  smoothShadowEdges();
  installWorldLook();
}

const edited = (): string[] => {
  Object.assign(CHUNKS, SHIPPED);
  installWorldLook();
  return Object.keys(SHIPPED).filter((name) => CHUNKS[name] !== SHIPPED[name]);
};

describe("the look in three's chunks", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    Object.assign(CHUNKS, SHIPPED);
  });

  it.each([
    ['the functions it reads', 'fog_pars_fragment', 'vec3 lookGrade( vec3 color ) {'],
    ["the clouds' shade and the shade under things", 'lights_fragment_begin', '#define LOOK_LIT'],
    ['the clouds on the suns', 'lights_fragment_begin', 'getDirectionalLightInfo( directionalLight, directLight );\n\t\tdirectLight.color *= lookSun;'],
    ['the foot, the rim, and the haze', 'opaque_fragment', 'outgoingLight = mix( outgoingLight, fogColor,'],
    ['the grade', 'tonemapping_fragment', 'gl_FragColor.rgb = lookGrade( gl_FragColor.rgb );'],
  ])('puts %s in once, however many renderers are made', (_what, chunk, text) => {
    expect(SHIPPED[chunk]).not.toContain(text);
    patchChunks();
    const patched = { ...CHUNKS };
    expect(patched[chunk]!.split(text)).toHaveLength(2);
    patchChunks();
    expect(CHUNKS).toEqual(patched);
  });

  /** Without a stencil every blade counts as shown everywhere, so the ground's depth would hide what stands on it from every ring. */
  it('goes into the chunks as a renderer is made, which asks its canvas for a stencil and for multisampling', () => {
    const canvas = document.createElement('canvas');
    const getContext = vi.spyOn(canvas, 'getContext').mockReturnValue(null);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => createWorldRenderer(canvas)).toThrow('WebGL');
    expect(getContext.mock.calls[0]).toEqual(['webgl2', expect.objectContaining({ stencil: true, antialias: true })]);
    const made = { ...CHUNKS };
    Object.assign(CHUNKS, SHIPPED);
    patchChunks();
    expect(made).toEqual(CHUNKS);
    expect(made).not.toEqual(SHIPPED);
  });

  /** Until then Chrome copies such a canvas blank, so no picture could be taken of a dreamer near again. */
  it('has a canvas that got its context back sized again', () => {
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    vi.spyOn(canvas, 'getContext').mockReturnValue(null);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => createWorldRenderer(canvas)).toThrow('WebGL');
    const sized = vi.spyOn(canvas, 'width', 'set');
    canvas.dispatchEvent(new Event('webglcontextrestored'));
    expect(sized.mock.calls).toEqual([[640]]);
  });

  /** By `LOOK_REACH`: `far` is above 0 outdoors, 0 in a room, and below 0 in a portrait, and `near` below 0 without clouds. */
  it.each([
    ['the clouds outdoors alone, and only while there are any', 'lights_fragment_begin', 'if ( fogFar > 0.0 && fogNear >= 0.0 ) {\n\tvec2 lookDrift'],
    ["a prop's darkened foot outdoors and in a room, not in a portrait", 'lights_fragment_begin', 'float lookContact = fogFar < 0.0 ? 0.0 : 0.5000'],
    ['the grade outdoors alone', 'tonemapping_fragment', 'if ( fogFar > 0.0 ) gl_FragColor.rgb = lookGrade( gl_FragColor.rgb );'],
  ])('draws %s', (_what, chunk, text) => {
    patchChunks();
    expect(CHUNKS[chunk]).toContain(text);
  });

  it('draws the rim and the haze outdoors alone', () => {
    patchChunks();
    const outdoors = /if \( fogFar > 0\.0 \) \{\n([\s\S]*?)\n\}\n#endif/.exec(CHUNKS['opaque_fragment']!)![1]!;
    for (const text of ['outgoingLight += ', 'outgoingLight = mix( outgoingLight, fogColor,']) {
      expect(outdoors).toContain(text);
      expect(CHUNKS['opaque_fragment']!.split(text)).toHaveLength(2);
    }
  });

  it("works the clouds of all but the ground and the turf out by the ground's own hash", () => {
    patchChunks();
    expect(CHUNKS['fog_pars_fragment']).toContain(noiseHashGLSL('lookHash'));
  });

  it('empties the fog, whose uniforms only carry what the look reads', () => {
    installWorldLook();
    expect(CHUNKS['fog_fragment']).toBe('');
  });

  it.each([
    ['fog_pars_fragment', 'uniform float fogFar;'],
    ['lights_fragment_begin', 'vec3 geometryPosition = - vViewPosition;'],
    ['lights_fragment_begin', 'getDirectionalLightInfo( directionalLight, directLight );'],
    ['opaque_fragment', '#ifdef OPAQUE'],
    ['tonemapping_fragment', 'gl_FragColor.rgb = toneMapping( gl_FragColor.rgb );'],
    ['fog_fragment', 'gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );'],
  ])('throws once three reshapes %s at "%s"', (chunk, text) => {
    CHUNKS[chunk] = SHIPPED[chunk]!.replace(text, 'reshaped;');
    expect(CHUNKS[chunk]).not.toBe(SHIPPED[chunk]);
    expect(installWorldLook).toThrow(chunk);
  });

  /** three puts its tone mapping ahead of the program, where no fog uniform is declared yet, so an edit reading one there would fail every program. */
  it('reads the fog only in chunks that come after its uniforms, in every lit shader', () => {
    const reading = edited().filter((name) => name !== 'fog_pars_fragment' && /\bfog(Color|Near|Far)\b/.test(CHUNKS[name]!));
    expect(reading.sort()).toEqual(['lights_fragment_begin', 'opaque_fragment', 'tonemapping_fragment']);
    for (const lit of ['standard', 'physical', 'lambert', 'phong', 'toon'] as const) {
      const shader = THREE.ShaderLib[lit]!.fragmentShader;
      const declared = shader.indexOf('#include <fog_pars_fragment>');
      expect(declared, lit).toBeGreaterThan(-1);
      for (const name of reading) expect(shader.indexOf(`#include <${name}>`), `${name} in ${lit}`).toBeGreaterThan(declared);
    }
  });
});

describe("the look's clock", () => {
  const colorAt = (hour: number): THREE.Color => {
    const look = new LookClock(false);
    look.light(hour, false);
    return look.fog.color;
  };
  const expectColor = (actual: THREE.Color, expected: THREE.Color): void => {
    for (const channel of ['r', 'g', 'b'] as const) expect(actual[channel]).toBeCloseTo(expected[channel], 9);
  };

  it('has the haze follow the hour, through the twilight color at 7 and 19 and darkened at night', () => {
    for (const hour of [8, 12, 18]) expectColor(colorAt(hour), new THREE.Color(0xdde8ee));
    for (const hour of [7, 19]) expectColor(colorAt(hour), new THREE.Color(0xf0c8a8));
    for (const hour of [0, 6, 20, 23]) expectColor(colorAt(hour), new THREE.Color(0x2a3860).multiplyScalar(0.28));
    // Eased, so a quarter of the way through a half turn it has gone 5/32 of the way.
    expectColor(colorAt(18.25), new THREE.Color(0xdde8ee).lerp(new THREE.Color(0xf0c8a8), 5 / 32));
  });

  it('weakens the clouds and the haze by night, and has a room take neither at any hour', () => {
    const look = new LookClock(false);
    const reach = (hour: number, indoors: boolean): number => {
      look.light(hour, indoors);
      return look.fog.far;
    };
    expect([7, 8, 12, 19].map((hour) => reach(hour, false))).toEqual([1, 1, 1, 1]);
    expect([0, 6, 20, 23].map((hour) => reach(hour, false))).toEqual([0.45, 0.45, 0.45, 0.45]);
    expect(reach(19.5, false)).toBeCloseTo(0.725, 9);
    expect([12, 23].map((hour) => reach(hour, true))).toEqual([0, 0]);
  });
});

describe('the look of the world on screen', () => {
  /** The fixture's models with a lamp among them. */
  const registry: ModelRegistry = {
    ...TEST_REGISTRY,
    objectModels: [...TEST_REGISTRY.objectModels, { ...TEST_REGISTRY.objectModels[0]!, id: 'lamp', light: { x: 0, y: 0.9, z: 0, kind: 'lamp' } }],
  };
  const fogOf = (scene: WorldScene): THREE.Fog => scene.scene.fog as THREE.Fog;

  const makeScene = (reducedMotion = false): WorldScene => {
    const tuft = new THREE.Group().add(new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.6, 0.1), new THREE.MeshStandardMaterial()));
    const assets = { ...stubModelAssets(), prototypeMeshes: () => prototypeMeshesOf(tuft) };
    return new WorldScene(
      assets,
      registry,
      1,
      reducedMotion,
      () => 0,
      undefined,
      undefined,
      () => 0,
    );
  };

  /** Draws the contact map that is due, and answers what it was drawn into. */
  const drawContacts = (scene: WorldScene): THREE.WebGLRenderTarget => {
    const renderer = recordingRenderer();
    scene.drawContacts(renderer);
    return renderer.renders.at(-1)!.target!;
  };

  /** How bright each pool light burns. */
  const pool = (scene: WorldScene): number[] =>
    scene.scene.children.flatMap((child) => ((child as THREE.PointLight).isPointLight === true ? [(child as THREE.PointLight).intensity] : []));

  /** Leaving a lit town, the town is still on screen until the player stands in the room. */
  it("keeps the town's look, its flames, and its contact map through a held door, and takes the room's at the reveal", () => {
    const scene = makeScene(true);
    scene.addSector(outdoorSector('EdariaSquare', { x: 0, z: 0 }, { placements: [{ id: 'lamp-1', modelId: 'lamp', x: 4, z: 6, yaw: 0, elevation: 0 }] }));
    scene.placeEntity(clientEntity());
    scene.setClock(23 * 3600);
    scene.tick(0.1);
    const flames = pool(scene);
    expect(flames.filter((intensity) => intensity > 0)).toHaveLength(1);
    const contacts = drawContacts(scene);
    let freed = false;
    contacts.addEventListener('dispose', () => (freed = true));
    const { fog } = scene.scene;
    const haze = fogOf(scene).color.clone();
    expect(fogOf(scene).far).toBe(LOOK_REACH.night);

    scene.enterSpace(new ClientWorld('EdariaInn', TEST_REGISTRY));
    scene.addSector(interiorSector('EdariaInn'));
    scene.setClock(23 * 3600);
    scene.tick(0.1);
    drawContacts(scene);
    expect(pool(scene)).toEqual(flames);
    expect(freed).toBe(false);
    expect(fogOf(scene).far).toBe(LOOK_REACH.night);
    expect(fogOf(scene).color).toEqual(haze);

    scene.placeEntity(clientEntity({ position: { x: 5, z: 5 } }));
    expect(fogOf(scene).far).toBe(LOOK_REACH.room);
    expect(pool(scene).every((intensity) => intensity === 0)).toBe(true);
    expect(freed).toBe(true);
    // The same fog throughout, or every program would be checked again.
    expect(scene.scene.fog).toBe(fog);
  });

  it('drifts the clouds, sways the grass, and runs the water by one clock, and holds all three still under reduced motion', () => {
    for (const reducedMotion of [false, true]) {
      const scene = makeScene(reducedMotion);
      scene.addSector(outdoorSector('Meadow', { x: 0, z: 0 }));
      for (let frame = 0; frame < 5; frame += 1) scene.tick(0.1);
      const swaying: THREE.Material[] = [];
      scene.scene.traverse((object) => {
        const mesh = object as THREE.InstancedMesh;
        if (mesh.isInstancedMesh && mesh.geometry.hasAttribute('aTilt')) swaying.push(mesh.material as THREE.Material);
      });
      expect(swaying.length).toBeGreaterThan(0);
      const moved = reducedMotion ? 0 : 0.5;
      expect(patchedShader(swaying[0]!).uniforms['uWindTime']!.value).toBeCloseTo(moved, 9);
      expect(fogOf(scene).near).toBeCloseTo(moved, 9);
      const ground = scene.scene.getObjectByName('somnio-ground') as THREE.Mesh;
      const flow = patchedShader(ground.material as THREE.Material).uniforms['uGroundFlow']!.value as number[];
      waterFlow(moved).forEach((cells, part) => expect(flow[part]).toBeCloseTo(cells, 9));
    }
  });
});
