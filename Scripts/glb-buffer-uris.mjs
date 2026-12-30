#!/usr/bin/env node
// Checks that every model under a directory carries the external files it references, printing
// one line per missing file and exiting 1 if any is missing.
//
// A self-contained binary GLB embeds its buffer and references nothing, which is what every model
// in today's pack does. A JSON glTF, including one carrying a `.glb` extension, which is legal and
// which a pipeline change could start emitting, references each `buffers[].uri` and `images[].uri`
// that three.js does not decode as a data URI. three.js resolves both kinds relative to the model
// URL at load time, so a missing one is a runtime 404 for the model's geometry or its texture.
//
// Both arrays, because glTF 2.0 declares external file references nowhere else — the pair is the
// whole surface, not a sample of it. The asset repo's `Pipeline/glb_buffer_uris.py` walks the same
// two for the producing side.
//
// **Each URI is checked as a path, not as the URI it was authored as.** glTF 2.0 *requires* `uri`
// to be URI-encoded, so a pack correctly shipping `hero mesh.bin` declares it as `hero%20mesh.bin`,
// and nginx percent-decodes the request before it reaches the filesystem. Checking the raw string
// would fail the build on a correct pack, and pass a pack whose file really is named with a
// literal `%20`, which the served client then 404s. So the normalization here has to be the
// consumer's: fold backslashes, then percent-decode, mirroring
// Blender's `io/com/path.py:uri_to_path` and the Python twin's `escapes_directory`, which decodes
// for exactly the same reason (a check that normalized differently from the consumer would pass
// strings the consumer still escapes with).
//
// Node rather than Python because everywhere this runs (a developer's web build, CI's pack check, and
// the `packages/web/Dockerfile` build stage) is guaranteed to have Node and not guaranteed to have
// Python. The asset repo keeps its own Python copy for the producing side; this repo is public and
// cannot import from that one.

import { readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'

const GLB_MAGIC = 0x46546c67 // 'glTF'
// three.js's `LoaderUtils.resolveURL` test for a data URI it passes through rather than fetches.
const DATA_URI = /^data:.*,.*$/i

/** Parses either container: a binary GLB's first (JSON) chunk, or a plain JSON glTF document. */
export function readGLTF(path) {
  const bytes = readFileSync(path)
  if (bytes.length >= 12 && bytes.readUInt32LE(0) === GLB_MAGIC) {
    const chunkLength = bytes.readUInt32LE(12)
    return JSON.parse(bytes.subarray(20, 20 + chunkLength).toString('utf8'))
  }
  return JSON.parse(bytes.toString('utf8'))
}

/**
 * A declared `uri` as the filesystem path its consumer will open.
 *
 * Backslashes fold to `/` first (a Windows-authored exporter writes them, and both Blender and
 * three.js treat them as separators), then percent-escapes decode. Decoding runs per *run* of
 * escapes with a fallback, mirroring Python's `unquote`, which leaves a malformed sequence such as
 * `%zz` alone rather than raising: this is a gate, and a URI it cannot decode must still be
 * reported as missing rather than crashing the build with a `URIError`.
 */
export function uriToPath(uri) {
  return uri.replace(/\\/g, '/').replace(/(?:%[0-9A-Fa-f]{2})+/g, (escapes) => {
    try {
      return decodeURIComponent(escapes)
    } catch {
      return escapes
    }
  })
}

/**
 * The external file paths `document` declares, in `buffers` then `images` order.
 *
 * The order is part of the contract rather than incidental: a model missing both its geometry and
 * its texture names the geometry first, the one that makes the model unloadable rather than
 * merely untextured.
 */
export function externalResourcePaths(document) {
  const paths = []
  for (const declared of [...(document.buffers ?? []), ...(document.images ?? [])]) {
    // An embedded resource has no `uri`, and a data: URI three.js decodes needs no separate file.
    // It decodes one only when it carries a comma; any other it fetches next to the model.
    if (declared.uri && !DATA_URI.test(declared.uri)) paths.push(uriToPath(declared.uri))
  }
  return paths
}

function isFile(path) {
  try {
    return statSync(path).isFile()
  } catch {
    return false
  }
}

/**
 * Each external file a `.glb` under `directory`, at any depth, references and the pack lacks.
 *
 * A model is found by the file it resolves to, a symlink included, as nginx serves it.
 */
export function missingResources(directory) {
  const models = readdirSync(directory, { recursive: true })
    .filter((path) => path.endsWith('.glb'))
    .map((path) => join(directory, path))
    .filter(isFile)
    .sort()
  return models.flatMap((model) =>
    externalResourcePaths(readGLTF(model))
      .filter((path) => !isFile(join(dirname(model), path)))
      .map((path) => ({ model, path })),
  )
}

// Guarded so the test suite can import this module without the CLI reading Vitest's arguments.
if (import.meta.main) {
  const [directory] = process.argv.slice(2)
  if (directory === undefined) {
    console.error('usage: glb-buffer-uris.mjs <models-directory>')
    process.exit(2)
  }
  const missing = missingResources(directory)
  for (const { model, path } of missing) {
    console.error(`ERROR: ${basename(model)} references '${path}', which is not in the pack.`)
  }
  if (missing.length > 0) process.exit(1)
}
