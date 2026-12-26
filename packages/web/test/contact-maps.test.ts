import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { objectModel } from '@somnio/core';
import type { SectorView } from '@somnio/protocol';
import { ClientWorld } from '@/client';
import type { ClientEntity } from '@/client';
import { HIDE_SECONDS } from '@/scene/animation';
import { BODY_SHADES_NAME, BODY_SHADE_POOL_SIZE } from '@/scene/bodyShades';
import { TURF_GLSL_FUNCTIONS } from '@/scene/groundMaterials';
import { prototypeMeshesOf } from '@/scene/modelAssets';
import type { ModelAssets } from '@/scene/modelAssets';
import { TURF_REACH } from '@/scene/scatter';
import { CONTACT_MAP_MS, LOADING_BUDGET_MS, WorldScene } from '@/scene/worldScene';
import { STATIC_SHADOW_LAYERS } from '@/scene/sunSnapshots';
import { TEST_REGISTRY, interiorSector, outdoorSector } from '../../core/test/support/worldFixture.ts';
import { lyingBody } from './helpers/lyingBody';
import { stubModelAssets } from './helpers/modelAssets';
import { patchedShader } from './helpers/patchedShader';
import { recordingCompiler } from './helpers/programVariants';
import { recordingRenderer } from './helpers/recordingRenderer';
import type { RecordingRenderer } from './helpers/recordingRenderer';
import { clientEntity } from './helpers/worldFixture';

/** A box half a meter wide and `height` tall, standing `off` the ground. */
const boxOf = (height: number, off = 0): THREE.Mesh =>
  new THREE.Mesh(new THREE.BoxGeometry(0.5, height, 0.5).translate(0, off + height / 2, 0), new THREE.MeshStandardMaterial());

/** Two models whose copies share their geometry, as the asset cache's do: a crate on the ground, and a sign hanging 1 m over it. */
const MODELS: Record<string, THREE.Object3D> = { box: boxOf(1), rug: boxOf(0.5, 1) };
const MODEL_ASSETS: Partial<ModelAssets> = {
  object: (id) => MODELS[id]?.clone(),
  prototypeMeshes: (id) => (MODELS[id] === undefined ? undefined : prototypeMeshesOf(MODELS[id])),
};

function makeScene(assets: Partial<ModelAssets> = MODEL_ASSETS, now: () => number = () => 0): WorldScene {
  return new WorldScene(stubModelAssets(assets), TEST_REGISTRY, 1, false, now, { rasterize: () => {} }, undefined, () => 0);
}

function placed(modelId: string, ...at: [x: number, z: number][]): Pick<SectorView, 'placements'> {
  return { placements: at.map(([x, z], index) => ({ id: `${modelId}-${index}`, modelId, x, z, yaw: 0, elevation: 0 })) };
}

/** A sector 20 m a side whose corner lies at (x, 0), with a crate in its middle unless told otherwise. */
const land = (name: string, x: number, overrides: Partial<SectorView> = placed('box', [10, 10])): SectorView => outdoorSector(name, { x, z: 0 }, overrides);

/** The contact map the ground over the sector whose corner lies at (x, 0) reads, and the rect it covers. */
function contactsAt(scene: WorldScene, x: number, size = 20): { map: THREE.Texture; rect: number[] } {
  const grounds: THREE.Mesh[] = [];
  scene.scene.traverse((object) => {
    if (object.name === 'somnio-ground' && object.position.x === x + size / 2) grounds.push(object as THREE.Mesh);
  });
  expect(grounds).toHaveLength(1);
  const { uniforms } = patchedShader(grounds[0]!.material as THREE.Material);
  return { map: uniforms['uGroundContacts']!.value as THREE.Texture, rect: (uniforms['uGroundContactRect']!.value as THREE.Vector4).toArray() };
}

/** The renders into contact maps, three a map: what stands there, then its two blurs. A sun's snapshot is captured through a shadow pass, which these have none of. */
const contactRenders = (renderer: RecordingRenderer): RecordingRenderer['renders'] => renderer.renders.filter((render) => render.shadows.length === 0);

/** The textures of the maps drawn, in order. */
function drawnMaps(renderer: RecordingRenderer): THREE.Texture[] {
  const renders = contactRenders(renderer);
  expect(renders.length % 3).toBe(0);
  return renders.filter((_, index) => index % 3 === 2).map((render) => render.target!.texture);
}

interface Frame {
  suns: number;
  maps: THREE.Texture[];
}

/** One frame up to the world's own render, as the game's loop runs it: what of the sun it captured, and the contact maps it drew. */
function frame(scene: WorldScene): Frame {
  const renderer = recordingRenderer();
  scene.tick(1 / 60);
  scene.drawCaptures(renderer);
  return { suns: renderer.renders.length - contactRenders(renderer).length, maps: drawnMaps(renderer) };
}

/** Draws every contact map that is due. */
function settle(scene: WorldScene): void {
  for (let count = 0; count < 20; count += 1) frame(scene);
  expect(frame(scene).maps).toEqual([]);
}

/** Where each copy of the meshes one frame drew into a contact map stands, by draw. */
function drawsOf(scene: WorldScene): number[][][] {
  const renderer = recordingRenderer();
  scene.drawContacts(renderer);
  const matrix = new THREE.Matrix4();
  return contactRenders(renderer)[0]!.drawn.map((object) => {
    const mesh = object as THREE.InstancedMesh;
    return Array.from({ length: mesh.count }, (_, index) => {
      mesh.getMatrixAt(index, matrix);
      const at = new THREE.Vector3().setFromMatrixPosition(matrix);
      return [at.x, at.z];
    });
  });
}

describe('what a contact map holds', () => {
  /** A wall has no underside, so only its top side says the ground inside its sloping foot is covered. Turf goes on under a leaf as low, and under a crown whose underside hangs clear. */
  it('takes the top side of what blocks a dreamer as lying on the ground as high as a blade reaches where no underside hangs below it, and of what does not within 17 cm', () => {
    const scene = makeScene({ ...MODEL_ASSETS, object: (id) => (id === 'rug' ? boxOf(0.3) : MODELS[id]?.clone()) });
    const blocks = (id: string): boolean => objectModel(TEST_REGISTRY, id)!.colliders.length > 0;
    expect([blocks('box'), blocks('rug')]).toEqual([true, false]);
    scene.addSector(land('West', 0, { placements: [...placed('box', [5, 5]).placements, ...placed('rug', [9, 9]).placements] }));
    const renderer = recordingRenderer();
    const firstBlur: unknown[] = [];
    const render = renderer.render.bind(renderer);
    renderer.render = (drawn: THREE.Object3D, camera) => {
      const standing = ((drawn as THREE.Mesh).material as THREE.ShaderMaterial | undefined)?.uniforms['standing'];
      if (standing !== undefined) firstBlur.push(standing.value);
      render(drawn, camera);
    };
    scene.drawContacts(renderer);
    const tops = contactRenders(renderer)[0]!.drawn.map(
      (mesh) => ((mesh as THREE.Mesh).material as THREE.ShaderMaterial).uniforms['topLying']!.value as number,
    );
    expect(tops).toEqual([expect.closeTo(TURF_REACH.height, 9), 0.17]);
    const shader = (render: number): string => ((contactRenders(renderer)[render]!.drawn[0] as THREE.Mesh).material as THREE.ShaderMaterial).fragmentShader;
    // Undersides in green and top sides in blue, the lowest of each, told apart before the first blur alone.
    expect(shader(0)).toContain('vec4( shade, gl_FrontFacing ? 0.0 : low, gl_FrontFacing && vHeight < topLying ? low : 0.0, 1.0 )');
    expect(shader(1)).toContain('max( here.g, here.b ) > clamp( 1.0 - 0.1700 / 0.6200, 0.0, 1.0 ) || here.b > here.g;');
    expect(firstBlur).toEqual([true, false]);
  });

  /** Turned round on either side alone, every shade, gap in the turf, and foam would lie away from the prop it comes from. */
  it('holds each point of the ground where the shaders look it up, and blurs a long sector as far along it as across', () => {
    const scene = makeScene();
    scene.addSector(land('West', 0, { ...placed('box', [4, 3]), size: { width: 20, depth: 10 } }));
    const renderer = recordingRenderer();
    const strides: number[][] = [];
    const render = renderer.render.bind(renderer);
    renderer.render = (drawn: THREE.Object3D, camera) => {
      const stride = ((drawn as THREE.Mesh).material as THREE.ShaderMaterial | undefined)?.uniforms['stride'];
      if (stride !== undefined) strides.push((stride.value as THREE.Vector2).toArray());
      render(drawn, camera);
    };
    scene.drawContacts(renderer);
    const at = new THREE.Vector3(4, 0, 3).project(contactRenders(renderer)[0]!.camera);
    // 1.5 m past the sector's corner, over 23 m by 13 m, with north at v 1.
    expect([(at.x + 1) / 2, (at.y + 1) / 2]).toEqual([expect.closeTo(5.5 / 23, 9), expect.closeTo(1 - 4.5 / 13, 9)]);
    expect(TURF_GLSL_FUNCTIONS).toContain('texture2D(map, vec2(0.0, 1.0) + vec2(1.0, -1.0) * (p - rect.xy) / rect.zw).rgb');
    expect(strides).toEqual([
      [expect.closeTo(1 / 17.5 / 23, 9), 0],
      [0, expect.closeTo(1 / 17.5 / 13, 9)],
    ]);
  });

  it('draws a model in one draw however often it stands, with what stands within reach of the border next door, and nothing that hangs or lies out of reach', () => {
    const scene = makeScene();
    scene.addSector(land('West', 0, { placements: [...placed('box', [5, 5], [12, 8]).placements, ...placed('rug', [9, 9]).placements] }));
    scene.addSector(land('East', 20, placed('box', [1, 10], [6, 10])));
    // Bodies stand on the ground too, and stay out.
    scene.placeEntity(clientEntity({ position: { x: 8, z: 8 } }));
    expect(drawsOf(scene)).toEqual([
      [
        [5, 5],
        [12, 8],
        [21, 10],
      ],
    ]);
  });

  it('covers its sector and 1.5 m past it, and gives the renderer its target back', () => {
    const scene = makeScene();
    scene.addSector(land('West', 0));
    const empty = contactsAt(scene, 0).map;
    const renderer = recordingRenderer();
    const held = new THREE.WebGLRenderTarget(1, 1);
    renderer.setRenderTarget(held);
    scene.drawContacts(renderer);
    expect(renderer.getRenderTarget()).toBe(held);
    const { map, rect } = contactsAt(scene, 0);
    expect(map).not.toBe(empty);
    expect(rect).toEqual([-1.5, -1.5, 23, 23]);
    expect([map.width, map.height]).toEqual([403, 403]);
  });

  it('keeps a map within 2,048 texels a side, however large the sector', () => {
    const scene = makeScene();
    scene.addSector(land('Editor', 0, { size: { width: 512, depth: 40 } }));
    frame(scene);
    settle(scene);
    const { map, rect } = contactsAt(scene, 0, 512);
    expect(rect.slice(2)).toEqual([515, 43]);
    expect([map.width, map.height]).toEqual([2048, 753]);
  });

  /** three keys a program by its scene's lights and fog and by the target it draws into, so one compiled for the world's scene or the canvas would compile again. */
  it('draws with the programs the prewarm compiled, instanced and into a target', async () => {
    const scene = makeScene();
    const compiler = recordingCompiler();
    await scene.prewarm(compiler.renderer);
    expect(compiler.renderer.getRenderTarget()).toBeNull();
    scene.addSector(land('West', 0));

    const renderer = recordingRenderer();
    const render = renderer.render.bind(renderer);
    const rendered: string[][] = [];
    renderer.render = (root, camera) => {
      compiler.renderer.setRenderTarget(renderer.getRenderTarget());
      rendered.push(compiler.uncompiled(root));
      render(root, camera);
    };
    scene.drawContacts(renderer);
    expect(rendered).toEqual([[], [], []]);
  });
});

describe('when a contact map is drawn', () => {
  it('draws one map a frame, the nearest the camera first, and none beside a capture of the sun', () => {
    const scene = makeScene();
    const xs = [40, 0, 20];
    for (const x of xs) scene.addSector(land(`Land${x}`, x));
    scene.placeEntity(clientEntity({ position: { x: 5, z: 10 } }));
    const frames = Array.from({ length: 12 }, () => frame(scene));
    expect(frames.some(({ suns }) => suns > 0)).toBe(true);
    expect(frames.filter(({ suns, maps }) => maps.length > (suns > 0 ? 0 : 1))).toEqual([]);
    expect(frames.flatMap(({ maps }) => maps)).toEqual([0, 20, 40].map((x) => contactsAt(scene, x).map));
  });

  it.each([
    ['waits while the loading work of the tick before it left no room', LOADING_BUDGET_MS - CONTACT_MAP_MS + 0.1, 0],
    ['is drawn where its worst case still fits', LOADING_BUDGET_MS - CONTACT_MAP_MS, 1],
  ])('%s', (_what, buildMs, maps) => {
    const clock = { ms: 0, buildMs: 0 };
    const scene = makeScene(
      {
        ...MODEL_ASSETS,
        object: (id) => {
          clock.ms += clock.buildMs;
          return MODELS[id]?.clone();
        },
      },
      () => clock.ms,
    );
    scene.spreadSectors = true;
    scene.addSector(land('West', 0));
    scene.placeEntity(clientEntity());
    settle(scene);
    // Far out of view, it is built a placement a frame.
    scene.addSector(land('Far', 200, placed('box', [5, 5], [6, 6])));
    scene.markContactsDue('West');
    clock.buildMs = buildMs;
    scene.tick(1 / 60);
    const renderer = recordingRenderer();
    scene.drawContacts(renderer);
    expect(drawnMaps(renderer)).toHaveLength(maps);
  });

  it('waits while a ground rasterized in the frame, where there is no worker, left no room', () => {
    const clock = { ms: 0 };
    const rasterize = (): void => {
      clock.ms += LOADING_BUDGET_MS;
    };
    const scene = new WorldScene(
      stubModelAssets(MODEL_ASSETS),
      TEST_REGISTRY,
      1,
      false,
      () => clock.ms,
      { rasterize },
      undefined,
      () => 0,
    );
    scene.addSector(land('West', 0));
    const drawn = [0, 1].map(() => {
      const renderer = recordingRenderer();
      scene.tick(1 / 60);
      scene.drawContacts(renderer);
      return drawnMaps(renderer).length;
    });
    expect(drawn).toEqual([0, 1]);
  });

  it("draws the player's own sector's map in a reveal's first frame, beside the sun's capture, and the next door's later", () => {
    const scene = makeScene();
    scene.enterSpace(new ClientWorld('outdoors', TEST_REGISTRY));
    for (const x of [0, 20]) scene.addSector(land(`Land${x}`, x));
    scene.placeEntity(clientEntity({ position: { x: 25, z: 10 } }));
    const first = frame(scene);
    expect(first.suns).toBeGreaterThan(0);
    expect(first.maps).toEqual([contactsAt(scene, 20).map]);
    expect(frame(scene)).toEqual({ suns: 0, maps: [contactsAt(scene, 0).map] });
  });

  it('is due again for a sector and those touching it as one is added and as its placement is moved, not for one further off', () => {
    const scene = makeScene();
    for (const x of [0, 40]) scene.addSector(land(`Land${x}`, x));
    settle(scene);
    const redrawn = (change: () => void): Set<THREE.Texture> => {
      change();
      return new Set(Array.from({ length: 3 * STATIC_SHADOW_LAYERS.length }, () => frame(scene)).flatMap(({ maps }) => maps));
    };
    const maps = (...xs: number[]): Set<THREE.Texture> => new Set(xs.map((x) => contactsAt(scene, x).map));
    expect(redrawn(() => scene.addSector(land('Land20', 20)))).toEqual(maps(0, 20, 40));
    expect(redrawn(() => scene.addSector(land('Land60', 60)))).toEqual(maps(40, 60));
    expect(redrawn(() => scene.markContactsDue('Land0'))).toEqual(maps(0, 20));
    // A sector leaving takes nothing away that the view could still reach.
    expect(redrawn(() => scene.removeSector('Land60'))).toEqual(new Set());
  });

  it('is due as the last placement of a sector entering in play is built, not before', () => {
    let ms = 0;
    const far = land('Far', 200, placed('box', [5, 5], [6, 6], [7, 7]));
    const scene = makeScene(
      {
        ...MODEL_ASSETS,
        object: (id) => {
          ms += 2;
          return MODELS[id]?.clone();
        },
      },
      () => ms,
    );
    scene.spreadSectors = true;
    scene.addSector(land('West', 0));
    scene.placeEntity(clientEntity());
    settle(scene);
    scene.addSector(far);
    const built = (): number => far.placements.filter(({ id }) => scene.placementNode('Far', id) !== undefined).length;
    const seen: [number, number][] = [];
    for (let count = 0; count < 4; count += 1) {
      scene.tick(1 / 60);
      const renderer = recordingRenderer();
      scene.drawContacts(renderer);
      seen.push([built(), drawnMaps(renderer).length]);
    }
    expect(seen).toEqual([
      [1, 0],
      [2, 0],
      [3, 1],
      [3, 0],
    ]);
  });

  it('leaves a placeholder out, and is due again once its model has loaded', async () => {
    const loaded = { yet: false };
    const scene = makeScene({ ...MODEL_ASSETS, object: (id) => (loaded.yet ? MODELS[id]?.clone() : undefined) });
    scene.addSector(land('West', 0));
    expect(drawsOf(scene)).toEqual([]);
    settle(scene);
    loaded.yet = true;
    await scene.prewarm();
    expect(drawsOf(scene)).toEqual([[[10, 10]]]);
  });

  it('leaves out what is drawn by day alone while it is not, and is due again as it comes and goes', () => {
    const light = { x: 0, y: 1, z: 0, kind: 'daylight', color: '#fff0d2', intensity: 9, distance: 4, night: 0 } as const;
    const objectModels = TEST_REGISTRY.objectModels.map((rule) => (rule.id === 'dais' ? { ...rule, light, byDay: true as const } : rule));
    const beam = boxOf(0.6);
    const scene = new WorldScene(
      stubModelAssets({ ...MODEL_ASSETS, object: (id) => (id === 'dais' ? beam.clone() : MODELS[id]?.clone()) }),
      { ...TEST_REGISTRY, objectModels },
      1,
      false,
      () => 0,
      { rasterize: () => {} },
      undefined,
      () => 0,
    );
    scene.addSector(interiorSector('Loft', { placements: [...placed('box', [2, 2]).placements, ...placed('dais', [6, 6]).placements] }));
    const standingAt = (hour: number): number[][] => {
      settle(scene);
      scene.setClock(hour * 3600);
      scene.tick(1 / 60);
      return drawsOf(scene).flat();
    };
    expect([standingAt(23), standingAt(12), standingAt(23)]).toEqual([
      [[2, 2]],
      [
        [2, 2],
        [6, 6],
      ],
      [[2, 2]],
    ]);
  });

  it('is due again for every sector once a lost context is back', () => {
    const scene = makeScene();
    for (const x of [0, 200]) scene.addSector(land(`Land${x}`, x));
    settle(scene);
    const renderer = recordingRenderer();
    scene.drawContacts(renderer);
    renderer.domElement.dispatchEvent(new Event('webglcontextrestored'));
    for (let count = 0; count < 3; count += 1) scene.drawContacts(renderer);
    expect(new Set(drawnMaps(renderer))).toEqual(new Set([0, 200].map((x) => contactsAt(scene, x).map)));
    expect(drawnMaps(renderer)).toHaveLength(2);
  });

  it('is freed with the ground it lies under', () => {
    const scene = makeScene();
    scene.addSector(land('West', 0));
    const renderer = recordingRenderer();
    scene.drawContacts(renderer);
    const freed: string[] = [];
    contactRenders(renderer)[0]!.target!.addEventListener('dispose', () => freed.push('map'));
    scene.addSector(land('West', 0, placed('box', [4, 4])));
    settle(scene);
    expect(freed).toEqual([]);
    scene.removeSector('West');
    expect(freed).toEqual(['map']);
  });

  it('is freed as the splash takes the screen', () => {
    const scene = makeScene();
    scene.addSector(land('West', 0));
    const renderer = recordingRenderer();
    scene.drawContacts(renderer);
    const freed: string[] = [];
    contactRenders(renderer)[0]!.target!.addEventListener('dispose', () => freed.push('map'));
    scene.showSplash();
    expect(freed).toEqual(['map']);
  });
});

describe('the shade under a body', () => {
  const shadesOf = (scene: WorldScene): THREE.InstancedMesh => scene.scene.getObjectByName(BODY_SHADES_NAME) as THREE.InstancedMesh;

  /** Each shade drawn: its middle, how far it reaches both ways, and its strength. */
  function shades(scene: WorldScene): { at: THREE.Vector3; reach: THREE.Vector3; strength: number }[] {
    const mesh = shadesOf(scene);
    const strengths = mesh.geometry.getAttribute('color');
    return Array.from({ length: mesh.visible ? mesh.count : 0 }, (_, index) => {
      const matrix = new THREE.Matrix4();
      mesh.getMatrixAt(index, matrix);
      const [at, reach] = [new THREE.Vector3(), new THREE.Vector3()];
      matrix.decompose(at, new THREE.Quaternion(), reach);
      return { at, reach, strength: strengths.getW(index) };
    });
  }

  /** A body of one bone, a box `height` tall hanging `off` the ground, whose head bone stands on top of it. */
  const bodyAssets = (off: number): Partial<ModelAssets> => ({
    ...MODEL_ASSETS,
    character: () => {
      const root = new THREE.Group();
      const head = new THREE.Bone();
      head.name = 'head';
      head.position.y = off + 1;
      root.add(boxOf(1, off), head);
      return root;
    },
  });
  const body = (id: string, overrides: Partial<ClientEntity> = {}): ClientEntity => clientEntity({ id, kind: 'peer', ...overrides });

  /** The clock as the sun rises, before it casts any shadow, so every shade is whole. */
  const SUNRISE = 6 * 3600;

  it('follows each body as one draw that casts nothing, wider under a wider body and fainter under one that hovers', () => {
    const scene = makeScene(bodyAssets(0));
    scene.setClock(SUNRISE);
    expect(shades(scene)).toEqual([]);
    scene.placeEntity(body('a', { position: { x: 4, z: 5 } }));
    scene.placeEntity(body('b', { position: { x: 8, z: 5 }, radius: 0.6 }));
    scene.updatePosition('a', { x: 4, z: 6 }, 0, 0);
    scene.tick(1 / 60);
    const [narrow, wide] = shades(scene);
    expect([narrow!.at.x, narrow!.at.z, wide!.at.x, wide!.at.z]).toEqual([4, 6, 8, 5]);
    expect(wide!.reach.x).toBeCloseTo(2 * narrow!.reach.x, 5);
    expect(narrow!.strength).toBe(1);
    expect(shadesOf(scene).castShadow).toBe(false);
    expect(shadesOf(scene).layers.mask).toBe(1);

    const flying = makeScene(bodyAssets(0.8));
    flying.setClock(SUNRISE);
    flying.placeEntity(body('bee'));
    flying.tick(1 / 60);
    expect(shades(flying)[0]!.strength).toBeLessThan(0.75);
    expect(shades(flying)[0]!.at.y).toBeCloseTo(narrow!.at.y, 9);
  });

  it('goes with a body driven off as the body does, and at once with one that leaves', () => {
    const scene = makeScene(bodyAssets(0));
    scene.setClock(SUNRISE);
    scene.placeEntity(body('monster:1', { kind: 'monster', position: { x: 4, z: 5 } }));
    scene.placeEntity(body('peer', { position: { x: 8, z: 5 } }));
    scene.fadeEntity('monster:1');
    const seen = Array.from({ length: 16 }, () => {
      scene.tick(0.1);
      return shades(scene).find(({ at }) => at.x === 4)?.strength;
    });
    expect(seen[6]).toBeCloseTo(1 - 0.7 / 1.5, 5);
    expect(seen.at(-1)).toBeUndefined();
    scene.removeEntity('peer');
    scene.tick(0.1);
    expect(shades(scene)).toEqual([]);
  });

  it('stretches from the feet to the head of a body that a pose lays down', () => {
    const scene = makeScene({ ...MODEL_ASSETS, ...lyingBody(() => boxOf(1), [0, 0.1, 1]) });
    scene.placeEntity(body('upright', { position: { x: 4, z: 5 } }));
    scene.placeEntity(body('lying', { position: { x: 8, z: 5 }, posture: { pose: 'lying' } }));
    scene.tick(1 / 60);
    const [upright, lying] = shades(scene);
    expect([upright!.at.x, upright!.at.z]).toEqual([4, 5]);
    const out = Math.hypot(lying!.at.x - 8, lying!.at.z - 5);
    expect(out).toBeGreaterThan(0.2);
    expect(lying!.reach.z).toBeCloseTo(upright!.reach.z + out, 5);
  });

  it('lies on the porch under a body standing there, as dark as on the ground', () => {
    const [porch, flat] = [true, false].map((standing) => {
      const world = new ClientWorld('outdoors', TEST_REGISTRY);
      const scene = makeScene(bodyAssets(0));
      const view = land('West', 0, standing ? placed('hall', [10, 10]) : { placements: [] });
      scene.setClock(SUNRISE);
      scene.enterSpace(world);
      world.addSector(view);
      scene.addSector(view);
      scene.placeEntity(clientEntity({ position: { x: 11.9, z: 11 } }));
      scene.tick(1 / 60);
      return shades(scene)[0]!;
    });
    expect(porch!.at.y).toBeGreaterThan(flat!.at.y + 0.1);
    expect([porch!.strength, flat!.strength]).toEqual([1, 1]);
  });

  it('gives way to the shadow the noon sun casts, less to a morning one, and at sunrise, at night, and in a room to none', () => {
    const shadeAt = (hour: number, brightness?: number): { reach: number; strength: number } => {
      const scene = makeScene(bodyAssets(0));
      scene.setClock(hour * 3600);
      scene.addSector(land('West', 0, brightness === undefined ? {} : { kind: 'interior', brightness }));
      scene.placeEntity(clientEntity({ position: { x: 4, z: 5 } }));
      scene.tick(1 / 60);
      const [{ reach, strength }] = shades(scene) as [ReturnType<typeof shades>[number]];
      return { reach: reach.x, strength };
    };
    const [sunrise, low, morning, noon, night, room] = [shadeAt(6), shadeAt(7), shadeAt(7.75), shadeAt(12), shadeAt(0), shadeAt(12, 60)];
    expect([noon.reach / sunrise.reach, noon.strength / sunrise.strength]).toEqual([expect.closeTo(0.65, 2), expect.closeTo(0.45, 2)]);
    for (const part of ['reach', 'strength'] as const) {
      expect(morning[part]).toBeGreaterThan(noon[part]);
      expect(morning[part]).toBeLessThan(sunrise[part]);
      for (const whole of [low, night, room]) expect(whole[part]).toBeCloseTo(sunrise[part], 6);
    }
  });

  it('fades with a body that crumbles', () => {
    const scene = makeScene(bodyAssets(0));
    scene.placeEntity(body('monster:1', { kind: 'monster' }));
    scene.crumbleEntity('monster:1');
    const seen = Array.from({ length: 4 }, () => {
      scene.tick(0.1);
      return shades(scene)[0]!.strength;
    });
    expect(seen).toEqual(seen.toSorted((a, b) => b - a));
    expect(new Set(seen).size).toBe(4);
    expect(seen.at(-1)).toBeLessThan(0.9);
  });

  it('goes out as a nightmare that lies in wait hides, and comes back as it comes out', () => {
    const clips = ['Idle', 'Buried', 'Emerge'].map((name) => new THREE.AnimationClip(name, 1, []));
    const scene = makeScene({ ...bodyAssets(0), clipsFor: () => clips });
    scene.setClock(SUNRISE);
    scene.placeEntity(body('monster:1', { kind: 'monster', characterModelId: 'horned-viper', gait: 'run' }));
    const after = (seconds: number): number => {
      for (let elapsed = 0; elapsed < seconds; elapsed += 0.05) scene.tick(0.05);
      return shades(scene)[0]!.strength;
    };
    expect(after(0.1)).toBe(1);
    scene.updateGait('monster:1', 'walk');
    const hiding = after(HIDE_SECONDS / 2);
    expect(hiding).toBeGreaterThan(0.1);
    expect(hiding).toBeLessThan(0.9);
    expect(after(HIDE_SECONDS)).toBe(0);
    scene.updateGait('monster:1', 'run');
    expect(after(0.5)).toBe(1);
  });

  it('stays under the bodies of a space held on screen until the next is revealed', () => {
    const scene = makeScene(bodyAssets(0));
    scene.addSector(land('West', 0));
    scene.placeEntity(clientEntity({ position: { x: 4, z: 5 } }));
    scene.tick(1 / 60);
    scene.enterSpace(new ClientWorld('EdariaInn', TEST_REGISTRY));
    scene.addSector(land('Inn', 0));
    scene.tick(1 / 60);
    expect(shades(scene).map(({ at }) => at.x)).toEqual([4]);
    scene.placeEntity(clientEntity({ position: { x: 9, z: 5 } }));
    scene.tick(1 / 60);
    expect(shades(scene).map(({ at }) => at.x)).toEqual([9]);
  });

  it('draws no more shades than its pool holds', () => {
    const scene = makeScene();
    for (let index = 0; index < BODY_SHADE_POOL_SIZE + 3; index += 1) scene.placeEntity(body(`peer:${index}`));
    scene.tick(1 / 60);
    expect(shades(scene)).toHaveLength(BODY_SHADE_POOL_SIZE);
  });
});
