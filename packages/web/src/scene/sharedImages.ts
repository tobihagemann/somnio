import type * as THREE from 'three';
import type { GLTFLoaderPlugin, GLTFParser } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { hashBytes } from '@somnio/core';

/** What a glTF's JSON says of its textures, as far as sharing them reads it. */
interface TextureDocument {
  textures: { source?: number; sampler?: number }[];
  images: { bufferView?: number; name?: string }[];
  samplers?: unknown[];
}

/**
 * Has every model whose file carries the same image, as the kits' props each carry their kit's atlas,
 * draw from one decoded image, which three uploads once. Each keeps a texture of its own over it.
 */
export class SharedImages {
  private readonly images = new Map<string, Promise<THREE.Texture>>();

  readonly plugin = (parser: GLTFParser): GLTFLoaderPlugin => ({
    name: 'SOMNIO_shared_images',
    loadTexture: (index) => this.textureOf(parser, index),
  });

  private textureOf(parser: GLTFParser, index: number): Promise<THREE.Texture> | null {
    const { textures, images, samplers } = parser.json as TextureDocument;
    const { source, sampler } = textures[index]!;
    const image = source === undefined ? undefined : images[source];
    if (image?.bufferView === undefined) return null;
    const read = parser.getDependency('bufferView', image.bufferView) as Promise<ArrayBuffer>;
    return read.then(async (bytes) => {
      const key = [
        image.name,
        bytes.byteLength,
        hashBytes(new Uint8Array(bytes)),
        JSON.stringify(sampler === undefined ? undefined : samplers?.[sampler]),
      ].join();
      const shared = this.images.get(key);
      const load = shared ?? parser.loadTextureImage(index, source!, parser.textureLoader);
      this.images.set(key, load);
      // `null` for an image that does not decode, whatever three's typings say, which leaves the model without it.
      const texture = (await load) as THREE.Texture | null;
      return shared === undefined || texture === null ? texture! : overSameImage(texture);
    });
  }
}

/** Another texture over the image of `texture`. three marks a clone's image as changed, which would have it uploaded again for every model. */
function overSameImage(texture: THREE.Texture): THREE.Texture {
  const { version } = texture.source;
  const copy = texture.clone();
  copy.source.version = version;
  return copy;
}
