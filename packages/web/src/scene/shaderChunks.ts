import * as THREE from 'three';

type ChunkName = keyof typeof THREE.ShaderChunk;

/**
 * Replaces `from` in one of three's shader chunks. It throws where three no longer has that text, and
 * leaves an edit already made alone, since the patches run once per renderer.
 *
 * A program's cache key does not hold the chunk's text, so every patch runs before any program compiles:
 * as each renderer is made.
 */
export function editChunk(chunk: ChunkName, from: string, to: string): void {
  if (THREE.ShaderChunk[chunk].includes(to)) return;
  requireChunkText(chunk, from);
  THREE.ShaderChunk[chunk] = THREE.ShaderChunk[chunk].replace(from, () => to);
}

export function requireChunkText(chunk: ChunkName, text: string): void {
  if (!THREE.ShaderChunk[chunk].includes(text)) throw new Error(`three's ${chunk} no longer has: ${text}`);
}
