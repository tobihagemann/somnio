#!/usr/bin/env node
// Holds the asset pack's `Web/Audio/` to what `packages/core/data/SoundRegistry.json` binds, and
// prints one line per fault, naming its clip and binding, exiting 1 on any.
//
// Every clip a cue, the title, or a place names must be in `audio.json` under the kind its binding
// plays it as: `sfx` for a cue, `music` for the title, and `ambience` or `music` for a place's slot.
// Each needs an `opus` and an `mp3` rendition whose files are in the directory. The client picks one
// rendition by `canPlayType`, so a missing one is silence on some browsers only. Music streams
// through a media element, which can loop only its whole file, so a track either plays once, with no
// `loop`, or loops exactly `{start: 0, end: frames}`. An ambience bed is decoded and looped between
// its points, so they must lie inside the clip.
//
// Plain JS rather than TypeScript: CI's pack check runs it on the runner's own Node, which does not
// strip types.

import { readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

const CODECS = ['opus', 'mp3']

const [registryPath, audioDir] = process.argv.slice(2)
if (registryPath === undefined || audioDir === undefined) {
  console.error('usage: check-audio-pack.mjs <SoundRegistry.json> <audio dir>')
  process.exit(2)
}

const registry = JSON.parse(readFileSync(registryPath, 'utf8'))
const clips = JSON.parse(readFileSync(join(audioDir, 'audio.json'), 'utf8')).clips ?? {}

/** Each clip the registry names, with every kind it is bound as and where the first such binding is. */
const bindings = new Map()
function bind(clipId, kind, where) {
  const kinds = bindings.get(clipId) ?? new Map()
  if (!kinds.has(kind)) kinds.set(kind, where)
  bindings.set(clipId, kinds)
}
for (const [cueId, cue] of Object.entries(registry.cues ?? {})) {
  for (const clipId of cue.clips ?? []) bind(clipId, 'sfx', `cues.${cueId}`)
}
bind(registry.title, 'music', 'title')
for (const [placeId, place] of Object.entries(registry.places ?? {})) {
  for (const kind of ['ambience', 'music']) {
    for (const time of ['day', 'night']) bind(place[kind]?.[time], kind, `places.${placeId}.${kind}.${time}`)
  }
}

function isFile(path) {
  try {
    return statSync(path).isFile()
  } catch {
    return false
  }
}

function loopFault(kind, loop, frames) {
  if (!Number.isInteger(frames) || frames <= 0) return `has no whole number of frames (${frames})`
  const start = loop?.start
  const end = loop?.end
  if (kind === 'music') {
    return loop === undefined || (start === 0 && end === frames) ? undefined : `loops ${start}..${end}, not its whole file 0..${frames}`
  }
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || start >= end || end > frames) {
    return `loops ${start}..${end}, not within 0..${frames}`
  }
  return undefined
}

const faults = []
for (const [clipId, kinds] of bindings) {
  const entry = Object.hasOwn(clips, clipId) ? clips[clipId] : undefined
  for (const [kind, where] of kinds) {
    const fault = (problem) => faults.push(`clip '${clipId}' (${where}) ${problem}`)
    if (entry === undefined) {
      fault('is not in audio.json')
      continue
    }
    if (entry.kind !== kind) fault(`is a '${entry.kind}' clip, bound as '${kind}'`)
    const renditions = Array.isArray(entry.renditions) ? entry.renditions : []
    for (const codec of CODECS) {
      const rendition = renditions.find((candidate) => candidate?.codec === codec)
      if (rendition === undefined) {
        fault(`has no ${codec} rendition`)
        continue
      }
      if (typeof rendition.file !== 'string' || !isFile(join(audioDir, rendition.file))) {
        fault(`names ${codec} file '${rendition.file}', which is not in the pack`)
      }
      if (kind === 'sfx') continue
      const problem = loopFault(kind, entry.loop, rendition.frames)
      if (problem !== undefined) fault(`${codec} rendition ${problem}`)
    }
  }
}

for (const fault of faults) console.error(`ERROR: Web/Audio ${fault}.`)
if (faults.length > 0) process.exit(1)
