import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { SectorView } from '@somnio/protocol';
import { rasterizeGround } from '@/scene/groundField';
import { GROUND_RECIPES, TURF_FLOORS } from '@/scene/groundMaterials';
import { prototypeMeshesOf } from '@/scene/modelAssets';
import { noiseLattice } from '@/scene/noiseLattice';
import { scatterSector } from '@/scene/scatter';
import { installWorldLook } from '@/scene/worldLook';
import { WorldScene } from '@/scene/worldScene';
import { TEST_REGISTRY, outdoorSector } from '../../core/test/support/worldFixture.ts';
import { stubModelAssets } from './helpers/modelAssets';
import { patchedShader } from './helpers/patchedShader';
import { recordingRenderer } from './helpers/recordingRenderer';

/** The turf as the scene draws it: how each tile stands ready for its first render, what each sector's reads, and what draws before and after it. */

function makeScene(): WorldScene {
  const pebble = new THREE.Group().add(new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), new THREE.MeshStandardMaterial()));
  const assets = stubModelAssets({ prototypeMeshes: () => prototypeMeshesOf(pebble) });
  return new WorldScene(
    assets,
    TEST_REGISTRY,
    1,
    false,
    () => 0,
    undefined,
    undefined,
    () => 0,
  );
}

const land = (name: string, x: number): SectorView =>
  outdoorSector(name, { x, z: 0 }, { placements: [{ id: 'box-1', modelId: 'box', x: 10, z: 10, yaw: 0, elevation: 0 }] });

/** The tiles of turf drawn, those of the sector at `x` alone where it is given. */
function turfTiles(scene: WorldScene, x?: number): THREE.InstancedMesh[] {
  const tiles: THREE.InstancedMesh[] = [];
  scene.scene.traverse((object) => {
    const mesh = object as THREE.InstancedMesh;
    if (mesh.isInstancedMesh !== true || !mesh.geometry.hasAttribute('aFloor')) return;
    const at = mesh.instanceMatrix.array[12]!;
    if (x === undefined || (at >= x && at < x + 20)) tiles.push(mesh);
  });
  return tiles;
}

/** The uniforms a tile's program draws with. */
const uniformsOf = (tile: THREE.InstancedMesh): Record<string, THREE.IUniform> => patchedShader(tile.material as THREE.Material).uniforms;

const contactMapOf = (tile: THREE.InstancedMesh): THREE.Texture => uniformsOf(tile)['uTurfContacts']!.value as THREE.Texture;

describe('the turf a scene draws', () => {
  /** three measures an instanced mesh with no box over every one of its tufts the first time it culls it. */
  it('has the box and the sphere of each tile before its first render, holding every blade of it at rest', () => {
    const scene = makeScene();
    scene.addSector(land('West', 0));
    scene.tick(0.016);
    const tiles = turfTiles(scene);
    expect(tiles).toHaveLength(9);
    for (const tile of tiles) {
      const [box, sphere] = [tile.boundingBox!.clone(), tile.boundingSphere!.clone()];
      tile.computeBoundingBox();
      expect(box.containsBox(tile.boundingBox!)).toBe(true);
      // No looser than a tuft's own reach a side.
      expect(box.getSize(new THREE.Vector3()).sub(tile.boundingBox!.getSize(new THREE.Vector3())).length()).toBeLessThan(0.7);
      expect(sphere.containsPoint(tile.boundingBox!.min) && sphere.containsPoint(tile.boundingBox!.max)).toBe(true);
    }
  });

  it("draws what the scatterer placed as it came, copying none of it, and colors it by the floors' own palettes", () => {
    const sector = land('West', 0);
    const scatter = scatterSector({ sector, neighbors: [], field: rasterizeGround({ sector, neighbors: [] }), registry: TEST_REGISTRY });
    const scene = new WorldScene(
      stubModelAssets({ prototypeMeshes: () => [] }),
      TEST_REGISTRY,
      1,
      false,
      () => 0,
      undefined,
      { scatter: (_inputs, done) => done(scatter) },
      () => 0,
    );
    scene.addSector(sector);
    scene.tick(0.016);
    const tiles = turfTiles(scene);
    expect(tiles.map((tile) => tile.count)).toEqual(scatter.turf.map((tile) => tile.floors.length));
    tiles.forEach((tile, index) => expect(tile.instanceMatrix.array).toBe(scatter.turf[index]!.matrices));
    const palette = uniformsOf(tiles[0]!)['uTurf']!.value as THREE.Color[];
    expect(palette.map((color) => color.getHex())).toEqual(TURF_FLOORS.flatMap((id) => GROUND_RECIPES[id].palette.slice(0, 3)));
  });

  it('takes its noise from the lattice the ground takes it from, and has the clouds take theirs there too', () => {
    const scene = makeScene();
    scene.addSector(land('West', 0));
    scene.tick(0.016);
    const drawn = [turfTiles(scene)[0]!, scene.scene.getObjectByName('somnio-ground') as THREE.Mesh].map((mesh) => mesh.material as THREE.Material);
    for (const material of drawn) {
      const shader = patchedShader(material);
      expect(shader.uniforms['uNoiseLattice']!.value).toBe(noiseLattice());
      expect(shader.fragmentShader.split('float groundNoise(vec2 p) {')).toHaveLength(2);
    }
    // What `lookNoise` stands for `groundNoise` by.
    expect(drawn.map((material) => Object.keys(material.defines ?? {}).filter((define) => define.startsWith('LOOK_')))).toEqual([
      ['LOOK_TURF'],
      ['LOOK_GROUND'],
    ]);
    installWorldLook();
    expect(THREE.ShaderChunk.fog_pars_fragment).toMatch(/#if defined\( LOOK_GROUND \) \|\| defined\( LOOK_TURF \)\s*#define lookNoise groundNoise\s*#else/);
  });

  /** An edit whose text three no longer has would leave the blades white, still, or standing through what lies on the ground, with no error. */
  it("draws in three's lit shader in its floor's color, shrunk away under what lies there, and bent about its root", () => {
    const scene = makeScene();
    scene.addSector(land('West', 0));
    scene.tick(0.016);
    const { vertexShader, fragmentShader } = patchedShader(turfTiles(scene)[0]!.material as THREE.Material, THREE.ShaderLib.lambert);
    for (const replaced of ['#include <begin_vertex>', '#include <project_vertex>']) expect(vertexShader).not.toContain(replaced);
    for (const replaced of ['#include <color_fragment>', '#include <normal_fragment_maps>']) expect(fragmentShader).not.toContain(replaced);
    const inOrder = (shader: string, texts: readonly string[]): void => {
      const at = texts.map((text) => shader.indexOf(text, shader.indexOf('void main()')));
      expect(at[0]).toBeGreaterThan(-1);
      expect(at).toEqual(at.toSorted((a, b) => a - b));
    };
    inOrder(vertexShader, ['vec3 transformed = vec3( position );', 'if ( turfStanding.b > 0.4 ) transformed = vec3( 0.0 );', 'vec2 tilt = aTilt + wind;']);
    inOrder(fragmentShader, ['diffuseColor.rgb = vTurf;', 'normal = normalize( vNormal );', '#include <lights_fragment_begin>']);
  });

  it("bends the flowers in three's lit shader as the turf", () => {
    const scene = makeScene();
    scene.addSector(land('West', 0));
    scene.tick(0.016);
    const flowers: THREE.Material[] = [];
    scene.scene.traverse((object) => {
      const { geometry, material } = object as THREE.Mesh;
      if (geometry?.hasAttribute('aTilt') === true && !geometry.hasAttribute('aFloor')) flowers.push(material as THREE.Material);
    });
    expect(flowers.length).toBeGreaterThan(0);
    for (const material of flowers) {
      const { vertexShader } = patchedShader(material, THREE.ShaderLib.standard);
      expect(vertexShader).not.toContain('#include <project_vertex>');
      expect(vertexShader).toContain('vec2 tilt = aTilt + wind;');
    }
  });

  it('has each sector read its own contact map, from the frame it is drawn', () => {
    const scene = makeScene();
    scene.addSector(land('West', 0));
    scene.addSector(land('East', 20));
    for (let frame = 0; frame < 3; frame += 1) scene.tick(0.016);
    const [west, east] = [turfTiles(scene, 0)[0]!, turfTiles(scene, 20)[0]!];
    const empty = contactMapOf(west);
    expect(contactMapOf(east)).toBe(empty);
    const renderer = recordingRenderer();
    for (let frame = 0; frame < 2; frame += 1) scene.drawContacts(renderer);
    const maps = [contactMapOf(west), contactMapOf(east)];
    expect(new Set([...maps, empty]).size).toBe(3);
    const rects = [west, east].map((tile) => (uniformsOf(tile)['uTurfContactRect']!.value as THREE.Vector4).x);
    expect(rects).toEqual([-1.5, 18.5]);
  });

  /**
   * A ring lies 6 cm over the ground, under the blades' tips. The stencil holds where a blade is what
   * shows, so it must be drawn after everything solid but the ground, and the ground's depth goes back
   * there before anything see-through draws.
   */
  it('draws after what stands on the ground and before the ground, whose depth then goes back under the blades alone', () => {
    const scene = makeScene();
    scene.addSector(land('West', 0));
    scene.tick(0.016);
    const [tile] = turfTiles(scene);
    const ground = scene.scene.getObjectByName('somnio-ground') as THREE.Mesh;
    const depth = tile!.parent!.children.find((mesh) => ((mesh as THREE.Mesh).material as THREE.Material).colorWrite === false) as THREE.Mesh;
    expect([0, tile!.renderOrder, ground.renderOrder, depth.renderOrder].every((order, at, orders) => at === 0 || order > orders[at - 1]!)).toBe(true);

    const [turf, put] = [tile!.material as THREE.Material, depth.material as THREE.Material];
    expect([turf.stencilWrite, turf.stencilFunc, turf.stencilZPass]).toEqual([true, THREE.AlwaysStencilFunc, THREE.ReplaceStencilOp]);
    expect(turf.stencilRef).toBeGreaterThan(0);
    expect([put.stencilWrite, put.stencilFunc, put.stencilZPass, put.stencilRef]).toEqual([true, THREE.NotEqualStencilFunc, THREE.KeepStencilOp, 0]);
    expect([put.depthFunc, put.depthWrite, put.transparent]).toEqual([THREE.AlwaysDepth, true, false]);
    // It lies in the ground's plane, past the ground's edge as far as a blade shows.
    depth.geometry.computeBoundingBox();
    const { min, max } = depth.geometry.boundingBox!;
    expect([min.y, max.y]).toEqual([expect.closeTo(0, 9), expect.closeTo(0, 9)]);
    expect(Math.max(min.x, min.z)).toBeLessThan(-0.6);
    expect(Math.min(max.x, max.z)).toBeGreaterThan(20.6);
  });
});
