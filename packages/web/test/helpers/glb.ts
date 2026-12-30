import * as THREE from 'three';

/**
 * A binary glTF of one bone and three meshes over one triangle: a body skinned to the bone, a
 * helmet that is not, sharing the body's material, and a skinned cape whose material cuts out.
 */
export function skinnedGLB(): ArrayBuffer {
  const positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
  const joints = new Uint8Array(12);
  const weights = new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]);
  const inverseBind = new Float32Array(new THREE.Matrix4().toArray());
  const binary = new Uint8Array(positions.byteLength + joints.byteLength + weights.byteLength + inverseBind.byteLength);
  const views = [positions, joints, weights, inverseBind].map((array) => new Uint8Array(array.buffer));
  let offset = 0;
  const bufferViews = views.map((view) => {
    binary.set(view, offset);
    const entry = { buffer: 0, byteOffset: offset, byteLength: view.byteLength };
    offset += view.byteLength;
    return entry;
  });
  const skinned = { attributes: { POSITION: 0, JOINTS_0: 1, WEIGHTS_0: 2 } };
  const document = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ children: [1, 2, 3, 4] }, { name: 'bone' }, { mesh: 0, skin: 0 }, { mesh: 1 }, { mesh: 2, skin: 0 }],
    meshes: [
      { primitives: [{ ...skinned, material: 0 }] },
      { primitives: [{ attributes: { POSITION: 0 }, material: 0 }] },
      { primitives: [{ ...skinned, material: 1 }] },
    ],
    materials: [{ name: 'body' }, { name: 'cape', alphaMode: 'MASK' }],
    skins: [{ joints: [1], inverseBindMatrices: 3 }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 0] },
      { bufferView: 1, componentType: 5121, count: 3, type: 'VEC4' },
      { bufferView: 2, componentType: 5126, count: 3, type: 'VEC4' },
      { bufferView: 3, componentType: 5126, count: 1, type: 'MAT4' },
    ],
    bufferViews,
    buffers: [{ byteLength: binary.byteLength }],
  };
  return packedGLB(document, binary);
}

/** What the asset pack's gaits with full hands are: one part, `spine_0`, turned from rest to a quarter turn about Y over a run of half a second, for a mace alone. */
export function carryGaitsGLB(): ArrayBuffer {
  const binary = new Uint8Array(24);
  binary.set(new Uint8Array(new Float32Array([0, 0.5]).buffer));
  const half = Math.round(Math.SQRT1_2 * 32767);
  binary.set(new Uint8Array(new Int16Array([0, 0, 0, 32767, 0, half, 0, half]).buffer), 8);
  const document = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0], extras: { carries: { 'heavy+': ['spine_0'] } } }],
    nodes: [{ name: 'spine_0' }],
    animations: [{ name: 'Running_A', samplers: [{ input: 0, output: 1 }], channels: [{ sampler: 0, target: { node: 0, path: 'rotation' } }] }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 2, type: 'SCALAR', min: [0], max: [0.5] },
      { bufferView: 1, componentType: 5122, normalized: true, count: 2, type: 'VEC4' },
    ],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: 8 },
      { buffer: 0, byteOffset: 8, byteLength: 16 },
    ],
    buffers: [{ byteLength: 24 }],
  };
  return packedGLB(document, binary);
}

function packedGLB(document: object, binary: Uint8Array): ArrayBuffer {
  // A chunk's length is a multiple of 4 bytes, the JSON padded with spaces.
  const text = JSON.stringify(document);
  const json = new TextEncoder().encode(text.padEnd(Math.ceil(text.length / 4) * 4, ' '));
  const glb = new Uint8Array(12 + 8 + json.byteLength + 8 + binary.byteLength);
  const header = new DataView(glb.buffer);
  header.setUint32(0, 0x46546c67, true);
  header.setUint32(4, 2, true);
  header.setUint32(8, glb.byteLength, true);
  header.setUint32(12, json.byteLength, true);
  header.setUint32(16, 0x4e4f534a, true);
  glb.set(json, 20);
  header.setUint32(20 + json.byteLength, binary.byteLength, true);
  header.setUint32(24 + json.byteLength, 0x004e4942, true);
  glb.set(binary, 28 + json.byteLength);
  return glb.buffer;
}
