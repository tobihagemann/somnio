import type * as THREE from 'three';

/** A material's shader as its `onBeforeCompile` leaves it, from one of three's own (`THREE.ShaderLib`) where its text matters. */
export function patchedShader(
  material: THREE.Material,
  { vertexShader, fragmentShader }: { vertexShader: string; fragmentShader: string } = { vertexShader: '', fragmentShader: '' },
): { uniforms: Record<string, THREE.IUniform>; vertexShader: string; fragmentShader: string } {
  const shader = { uniforms: {}, vertexShader, fragmentShader };
  material.onBeforeCompile(shader as never, undefined as never);
  return shader;
}
