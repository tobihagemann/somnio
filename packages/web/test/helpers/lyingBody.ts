import * as THREE from 'three';
import type { ModelAssets } from '@/scene/modelAssets';

/** A body of one mesh that every lying clip holds with its head at `head`, off to the side of its feet. A body is held in a pose only while its clips are drawn. */
export function lyingBody(mesh: () => THREE.Mesh, head: readonly [x: number, y: number, z: number]): Pick<ModelAssets, 'character' | 'clipsFor'> {
  const clips = ['Lie_Down', 'Lie_Idle', 'Lie_StandUp'].map(
    (name) => new THREE.AnimationClip(name, 1, [new THREE.VectorKeyframeTrack('head.position', [0, 1], [...head, ...head])]),
  );
  return {
    character: () => {
      const bone = Object.assign(new THREE.Bone(), { name: 'head' });
      bone.position.set(...head);
      return new THREE.Group().add(mesh(), bone);
    },
    clipsFor: () => clips,
  };
}
