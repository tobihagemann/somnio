#!/usr/bin/env node
// Writes the model manifest, `manifest.json` in the models directory: each `.glb` stem there to the
// first 12 hex characters of its SHA-256, sorted by file name. The client asks for every model under its
// hash (`?h=`) and revalidates the manifest on every load, so a deploy refetches only the models that changed.

import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'

const [modelsDir] = process.argv.slice(2)
if (modelsDir === undefined) {
  console.error('usage: model-manifest.mjs <models dir>')
  process.exit(2)
}

const manifest = Object.fromEntries(
  readdirSync(modelsDir)
    .sort()
    .map((name) => join(modelsDir, name))
    .filter((path) => !basename(path).startsWith('.') && path.endsWith('.glb') && statSync(path).isFile())
    .map((path) => [basename(path, '.glb'), createHash('sha256').update(readFileSync(path)).digest('hex').slice(0, 12)]),
)
writeFileSync(join(modelsDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`)
