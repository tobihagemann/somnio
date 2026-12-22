#!/usr/bin/env node
// Writes each rendition's `hash` into the `audio.json` of the audio directory: the first 12 hex
// characters of its file's SHA-256. The client asks for every rendition under its hash (`?h=`) and
// revalidates `audio.json` on every load, so a deploy refetches only the sounds that changed.

import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const [audioDir] = process.argv.slice(2)
if (audioDir === undefined) {
  console.error('usage: audio-hashes.mjs <audio dir>')
  process.exit(2)
}

const manifestPath = join(audioDir, 'audio.json')
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
for (const rendition of Object.values(manifest.clips).flatMap((clip) => clip.renditions)) {
  const bytes = readFileSync(join(audioDir, rendition.file))
  rendition.hash = createHash('sha256').update(bytes).digest('hex').slice(0, 12)
}
writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`)
