import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { FirstDraws } from '@/scene/firstDraws';
import type { FirstDrawRenderer } from '@/scene/firstDraws';

/** A browser builds a program's pipeline at its first draw, with every frame standing still, so it is drawn while nothing is seen. */
describe('the first draws', () => {
  /** What draws the world, whose GPU has done each frame the moment it is asked, unless `busy`, and whose programs go by their material's name. */
  function gpu() {
    const state = { busy: false };
    const context = {
      SYNC_STATUS: 1,
      SIGNALED: 2,
      SYNC_GPU_COMMANDS_COMPLETE: 3,
      fenceSync: () => ({}),
      deleteSync: () => {},
      getSyncParameter: () => (state.busy ? 0 : 2),
    };
    const ids = new Map<string, number>();
    const idOf = (name: string): number => ids.get(name) ?? ids.set(name, ids.size).get(name)!;
    const renderer = {
      getContext: () => context,
      properties: { get: (material: THREE.Material) => ({ currentProgram: { id: idOf(material.name) } }) },
    } as unknown as FirstDrawRenderer;
    return { state, renderer };
  }

  function drawing() {
    const disposed: string[] = [];
    const draws = new FirstDraws((root) => disposed.push(root.name));
    const { state, renderer } = gpu();
    const camera = new THREE.OrthographicCamera();
    /** The materials the next render draws. */
    const step = (unseen = true, may = unseen): string[] => {
      draws.step(renderer, unseen, may);
      const drawn: string[] = [];
      draws.root.traverse((object) => {
        if ((object as THREE.Mesh).isMesh && object.layers.test(camera.layers)) drawn.push(((object as THREE.Mesh).material as THREE.Material).name);
      });
      return drawn;
    };
    const steps = (count: number): string[][] => Array.from({ length: count }, () => step());
    return { draws, state, step, steps, disposed };
  }

  /** A model whose meshes draw with materials of these names, each hung on the one before it. */
  function model(name: string, ...materials: (string | THREE.MeshStandardMaterialParameters)[]): THREE.Object3D {
    const root = new THREE.Group();
    root.name = name;
    let parent: THREE.Object3D = root;
    for (const each of materials) {
      const mesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial(typeof each === 'string' ? { name: each } : each));
      parent.add(mesh);
      parent = mesh;
    }
    return root;
  }

  it('draws one, then twice as many each time the GPU has done the last at once, and lets each model go once all of it is drawn', () => {
    const { draws, steps, disposed } = drawing();
    draws.add(model('tree', 'bark', 'leaves'));
    draws.add(model('bed', 'wood', 'cloth', 'brass'));
    expect(steps(4)).toEqual([['bark'], [], ['leaves', 'wood'], []]);
    expect(disposed).toEqual(['tree']);
    expect(steps(2)).toEqual([['cloth', 'brass'], []]);
    expect([disposed, draws.due]).toEqual([['tree', 'bed'], false]);
  });

  it('draws nothing more while the GPU is behind, and starts from one again', () => {
    const { draws, state, step, steps } = drawing();
    draws.add(model('tree', 'bark', 'leaves', 'moss', 'fruit'));
    expect(step()).toEqual(['bark']);
    state.busy = true;
    expect(steps(3)).toEqual([[], [], []]);
    expect(draws.caughtUp).toBe(false);
    state.busy = false;
    expect(steps(2)).toEqual([['leaves'], []]);
    expect(draws.caughtUp).toBe(true);
  });

  it('draws a pipeline once, whichever models draw with it, and again where a material blends or keeps no color', () => {
    const { draws, steps, disposed } = drawing();
    const wood = [{ name: 'wood' }, { name: 'wood', transparent: true }, { name: 'wood', colorWrite: false }];
    draws.add(model('table', ...wood));
    draws.add(model('chair', ...wood));
    expect(steps(4).flat()).toEqual(['wood', 'wood', 'wood']);
    expect(steps(2)).toEqual([[], []]);
    expect([disposed, draws.due]).toEqual([['table', 'chair'], false]);
  });

  it('draws what is needed soon ahead of the rest, in the order it came', () => {
    const { draws, steps } = drawing();
    draws.add(model('body', 'skin'));
    draws.add(model('tree', 'bark'), true);
    draws.add(model('wall', 'stone'), true);
    expect(steps(3).flat()).toEqual(['bark', 'stone', 'skin']);
  });

  it('draws nothing where the world is seen, lets go of what it drew before, and goes on once it is unseen again', () => {
    const { draws, step } = drawing();
    draws.add(model('tree', 'bark', 'leaves'));
    expect(step()).toEqual(['bark']);
    expect([step(false), step(false), draws.due]).toEqual([[], [], true]);
    expect(step()).toEqual(['leaves']);
  });

  it('covers no pixel, and is drawn wherever the camera looks', () => {
    const { draws, step } = drawing();
    const tree = model('tree', 'bark');
    draws.add(tree);
    step();
    draws.root.updateMatrixWorld(true);
    const mesh = tree.children[0]!;
    expect(mesh.getWorldScale(new THREE.Vector3()).length()).toBeLessThan(1e-5);
    expect(mesh.frustumCulled).toBe(false);
  });

  it('draws a pipeline again once a lost context has lost it', () => {
    const { draws, steps } = drawing();
    draws.add(model('table', 'wood'));
    steps(2);
    draws.restart();
    draws.add(model('chair', 'wood'));
    expect(steps(2).flat()).toEqual(['wood']);
  });
});
