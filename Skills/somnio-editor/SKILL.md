---
name: somnio-editor
description: "Serve the localhost web map editor and drive it with agent-browser for hands-on testing. Use when the user asks to run, open, launch, or try the editor, to test a change in the editor, or to author/edit .somnio-sector files. The editor is offline (no server, database, or login needed) and dev-only — it is served by vite dev alone and never ships."
---

# Run Editor (Local Dev)

The editor is a second Vite entry point in `packages/web/` (`editor.html` + `src/editor/**`) for
`.somnio-sector` map files. Fully offline — no gameplay server, Postgres, or login — and
dev-only by construction: `editor.html` is never in `build.rollupOptions.input`, so it cannot
reach `dist/` or the shipped image (`npm run build` asserts this after every bundle).

## Step 1: Serve the editor

Node 24.17.0+ (`.nvmrc`). For real models and styled panels, build the served asset root from
the `somnio-assets` working tree first (placeholders and unstyled panels otherwise — fine for
most editor testing):

```bash
SOMNIO_ASSET_SOURCE="<asset-pack-root>" SOMNIO_WEB_ASSET_DEST=packages/web/public/assets Scripts/bundle-web-assets.sh
mkdir -p sectors && cp packages/core/fixtures/sectors/*.somnio-sector sectors/
npm ci && npm run editor --workspace packages/web
```

The copy only adds files. A staging directory seeded before a fixture rename still holds the old
stems, and an old outdoor sector overlaps its renamed copy, so delete the old stems.

`npm run editor` opens `http://localhost:17669/editor.html` and sets `SOMNIO_EDITOR_SECTORS_DIR`
(default: the repo-root `sectors/`). That variable is the load-bearing part, since it is both the
gate and the root of the file API. A bare `npm run dev --workspace packages/web` never mounts it,
and an editor served that way can render but cannot list, open, create, or save anything. Point
the variable elsewhere to author a different directory:

```bash
SOMNIO_EDITOR_SECTORS_DIR=/path/to/sectors npm run editor --workspace packages/web
```

The `editor` script asks for 17669 and passes `--open` to launch a browser. Vite refuses a
second dev server from the same checkout ("Found another Vite dev process for this project ...
Pass --bypass-lock to bypass this check."), so while this checkout's client Vite runs,
`npm run editor` does not start. A Vite from another checkout holds no lock here, so the editor
moves to the next free port instead. Either way 17669 keeps serving `editor.html` without the
file API. To serve the editor beside a running client, or with agent-browser as the only
browser, start Vite on a port of your own from `packages/web`, passing `--bypass-lock`. The
variable has no default there, so name the staging directory:

```bash
SOMNIO_EDITOR_SECTORS_DIR=../../sectors npx vite --port <port> --strictPort --bypass-lock
```

Then open `http://localhost:<port>/editor.html` in Step 2 in place of the default port.

The API is loopback-only (`/__editor/sectors`; GET list, GET/PUT per stem, no DELETE) and
saves atomically, so a running dev server can read the files while you author them. Save As
writes the new name and leaves the original file in place.

## Step 2: Drive it with agent-browser

`window.somnioEditor` is the debug surface (always installed — the page is dev-only), read-only but for `takeMapPictures`.
Gate every wait on a predicate over it, not a sleep:

```bash
agent-browser open 'http://localhost:17669/editor.html'
agent-browser wait --fn 'window.somnioEditor !== undefined && window.somnioEditor.overlay() === "sectorPicker"'
agent-browser snapshot -i        # tool palette, inspector, picker rows are real DOM with refs
agent-browser eval 'const b=[...document.querySelectorAll("button")]; b.find(x=>x.textContent==="EdariaSquare").click(); "ok"'
agent-browser wait --fn 'window.somnioEditor.sectorName() === "EdariaSquare"'
agent-browser eval 'window.somnioEditor.placeholderObjectCount()'   # 0 = real models resolved
```

| Call | Returns |
|---|---|
| `sectorName()` | loaded sector id, `''` before the first open |
| `body()` | record counts per array (`placements`, `blockers`, `doors`, `npcs`, `monsterSpawns`, `marks`) |
| `selection()` | `[{ kind, id }]`; `kind` is `'placement' \| 'blocker' \| 'door' \| 'npc' \| 'monsterSpawn' \| 'mark' \| 'spawn'`, `id` the record's id |
| `tool()` | `'select' \| 'placement' \| 'blocker' \| 'npc' \| 'monsterSpawn' \| 'ground' \| 'spawn'` |
| `issues()` | `string[]` of what `buildWorld` would report at the server's boot: one `<record> "<id>": <message>` line per record the overlay marks in red, preceded by the reason when the world would not load at all; `[]` for a clean sector |
| `overlay()` | `'gameMenu' \| 'newMap' \| 'sectorSettings' \| 'about' \| 'preferences' \| 'sectorPicker' \| 'saveAs' \| undefined` |
| `isDirty()` | unsaved changes against the last save/load checkpoint |
| `undoDepth()` | committed undo steps |
| `placeholderObjectCount()` | placements still rendering placeholders |
| `cameraScale()` | orthographic vertical half-height |
| `takeMapPictures(names?)` | the one call that writes something: takes the maps' pictures of the committed sectors named, or of all, and resolves once they are written, or rejects naming the sector it stopped at. See [Take the maps' pictures](references/take-the-maps-pictures.md) |
| `findFlicker(tell, names?)` | looks for what flickers in the committed sectors named, or in all, by drawing each view again and again with the camera and the sun moved by little, calls `tell` with each find, and writes nothing. See [Find what flickers](references/find-what-flickers.md) |

**Canvas input.** The WebGL canvas has no AX elements; drive it with synthetic events on
`#somnio-editor-canvas` — `PointerEvent` down/move/up for select/place/drag/marquee (Shift for
additive), `KeyboardEvent` on `window` for commands. Commands bind on `metaKey || ctrlKey`:
S save, Shift+S save-as, Z/Shift+Z undo/redo, D duplicate, G grid, C/V copy/paste, A select
all; Delete removes; arrows nudge by 1 cm (Shift = grid step). All are suppressed while a
text field has focus — `document.activeElement?.blur?.()` first. Esc during a drag abandons it:
what was dragged goes back, no undo step lands, and the selection stays. With no drag under
way, Esc walks the overlay state machine.

**Verify via file (decisive).** After a save, read the sector JSON out of the sectors
directory — screenshots can lie, the saved file cannot. An unedited open+save is byte-identical
to the input (`cmp` against the fixture), so any diff is exactly your edit. Defaults are left
out of the file (`yaw` and `elevation` at 0, a mark's `opacity` at 1, empty arrays, an NPC's
Service at None and Greeting blank, a dialog step's For at Everyone, a door's night flag off), so an absent key is not a lost edit. `packages/core/docs/sector-format.md` has the full shape.

## Notes

- Before furnishing a room, placing an outdoor prop with a front, or building town walls, read
  [Furnish a room](references/furnish-a-room.md).
- After a change to what a committed sector shows, [take its picture for the maps again](references/take-the-maps-pictures.md).
- After a change to a shader, to the light or its shadows, or to what a committed sector shows,
  [find what flickers](references/find-what-flickers.md).
- To change sectors from a script, go through the codec (`readSectorFile`, edit, `writeSectorFile`
  in `packages/core/src/sectorFile.ts`), and assert that an unedited file comes back identical
  before changing any. Where a change renames a vocabulary the reader checks (an NPC's `service`, a
  spawn's `kind`), the new reader refuses the old files, so map the old values in the raw JSON
  first. Python writes an unedited file's bytes with
  `json.dumps(doc, indent=2, sort_keys=True, ensure_ascii=False) + "\n"`, but it writes a computed
  whole number as `3.0`, leaves no defaults out, and checks nothing, so pass its result through the
  codec. Leave an outdoor sector's `gen-` records alone: change
  `packages/core/scripts/compose/rules.ts` and run the generator, which rewrites them all. When reading the whole of `packages/core/fixtures/sectors`,
  keep only names ending in `.somnio-sector`, since a tool may leave a hidden folder there, or
  call `loadSectorFixtures()` from `packages/core/test/support/sectorFixture.ts`.
- The sector's single spawn point is selected as `{ kind: 'spawn', id: 'spawn' }`. Placements
  move and rotate but do not resize, blockers rotate and resize, monster-spawn areas resize, and
  a ground mark only moves.
  A single selected placement, blocker, NPC, or spawn point carries a facing handle; a
  placement's or a blocker's turns its `yaw`. A turned blocker's resize handles follow its own
  axes.
- Collision comes from the registry: a placement blocks through its model's colliders, and the
  overlay shows them along with walk surfaces, ledges, door triggers, and arrival points. Add a
  blocker only for ground no model covers, and turn it to follow what is drawn there: a
  dreamer may be stopped at most 0.1 m short of a collider or of the line across a narrow opening
  (at most 0.8 m) between two, or 0.3 m short of painted water (`unseen-walls.test.ts`, "Blockers" in `packages/core/docs/sector-format.md`).
- The ground tool paints marks with the brush its palette entry carries: a material, and a
  stroke's radius, capped at the widest the sector takes. A drag paints one stroke. Taps lay a
  polygon's vertices, and Enter or a double-click closes them into one mark (the double-click's
  own taps add nothing). Esc or another tool drops the polygon. Every point is clamped to where
  the codec accepts it, so a stroke dragged across the edge is kept, not refused. The scene
  paints the mark with the game's feather once the worker answers. The overlay draws each mark's
  outline in purple, and a polygon in progress in yellow.
- The overlay marks in red what `buildWorld` would report at the server's boot, and `issues()`
  lists the same: a door that does not resolve, has no sound counterpart, or arrives on
  something solid (an NPC included). A door that arrives within a nightmare's notice of a monster
  spawn's area is reported too, though it stays live. So are walk surfaces of two placements that
  overlap, an `elevation` on a model with walk surfaces or a mound, an unmapped model, an NPC outfit
  no client would draw, a seated NPC with no seat of its own, and a leg of a monster spawn's route that a body of its kind cannot walk straight.
  What the server logs at boot about the rules' named sectors is not among them. That is an
  `EdariaInn` without a spawn, a quest a quest needs that does not exist, and anything a quest in
  `packages/core/data/quests.json` names that is not loaded. That covers a
  carrier, such as `npc:Graveyard/memor` or the board's fixture `fixture:EdariaSquare/fixture-1`,
  and a sector, such as `BeeFields`, which the Healers' trial names, or `BlossomMeadow` or
  `BlossomWood`. It covers more things of a group than the sector has, and a named elite no spawn
  keeps, too. Renaming such an NPC, fixture, sector, or group of things breaks the quests that name
  it. It is also a resize of `BlossomMeadow`, `BeeFields`, or `BlossomWood` that leaves outside it the
  hidden place the Mystics' trial puts there (sector-relative at `(17, 39.5)`, `(37.5, 37.5)`,
  and `(35.5, 18)`). Tacita's dialog in `EdariaMysticTower` hints at each place, so moving one
  means rewording its hint.
- Doors, NPCs, and monster spawns carry a text label (`<door id> -> <sector>/<door>`, the
  NPC's name, `<kind> x<maxAlive>`). The labels are DOM elements (`.editor-label`,
  `.editor-label--issue` in red), so `agent-browser snapshot` sees them.
- A door has no tool. Select a placement: its inspector lists its doors and offers an
  `Add door at <anchor>` button per free anchor of its model. The new door is `door-<n>` with
  an empty target, so it shows as an issue until Target sector and Target door are picked in
  the door's own inspector. Deleting a placement deletes its doors, and a door is copied only
  together with its placement.
- A fixture has no tool either. A placement's inspector carries a `Service` picker: a service
  attaches a fixture to the placement (`fixture-<n>`, one to a placement), as the notice board
  on `EdariaSquare` carries the bounty board's, and None removes it. Renaming the placement
  re-points its fixture, deleting it deletes the fixture, and copy and paste carries the fixture
  along under a new id. A fixture has no label of its own and is not selected apart from its
  placement; read it from the saved file's `fixtures`.
- A door's inspector carries an `Opens only at night` checkbox under its target pickers, which sets `nightOnly: true`
  on the door; unticked, the key is left out of the file. The game opens such a door from 20:00
  to 06:00 world time. Set it on the outer door of a pair only, so no dreamer is shut in. No
  committed door may carry it, so every master is reachable at any hour: `sector-goldens.test.ts`
  fails on one that does. Use it in a scratch sector directory.
- A monster spawn's inspector carries `Respawn seconds` and then `Elite chance` under
  `Max alive`. `Respawn seconds` is the spawn's own respawn time, rounded to whole seconds;
  emptied, the key is left out of the file and the spawn takes its kind's. `Elite chance` is the
  chance, clamped to 0 to 1 and rounded to hundredths, that a monster it spawns is an elite. At
  0 the key is left out of the file. A spawn of a kind in `BOSS_MOVES` spawns a boss whatever
  it says. Its `Kind` picker leaves out the kinds only
  a boss brings into its fight (`SUMMONED_KINDS`: the Nurse Bee, the Thornling). The spawn's label
  shows only `<kind> x<maxAlive>`, not the chance.
- Placement tools place on tap; only the Select tool picks. The placement tool stamps the
  model of the placement selected last (the registry's first model until then); change it in
  the placed record's inspector.
- Picking prefers NPCs > the spawn point > door triggers > placements > blockers > monster
  spawns > ground marks, back-to-front within a kind. A mark is hit on its shape, not on the
  ground its points span. A placement is hit-tested on its model's footprint at its yaw, so a
  click on a prop selects the prop and not a rect under it; a door trigger lies inside its
  building's footprint, so it wins there.
- Inspector fields are meters (degrees for `yaw` and facing) and commit on Return or blur only.
  A press on the canvas, a selection change, or Esc blurs a focused field first, so its draft
  is committed. An unparseable draft reverts, and an equal value commits nothing. Each commit
  is one undo step. An NPC's New step box is the exception: blur and Save leave its line out,
  and only Add step or Enter adds it. Until then it keeps the line for that NPC, through
  selecting another and through a rename, but not once the NPC is deleted, another sector is
  opened, or a new map is made.
- A dragged mark previews as its outline and repaints on commit. Marks paint in array order, so
  a later mark covers an earlier one.
- Grid snap lives in Preferences (game menu), persisted under `somnio.editor.gridSnap`:
  1, 0.5, 0.25, or 0.1 m, or free (stored as `0`). An absent key means 0.5 m, not free.
  Snapping rounds to the nearest step, and every authored value is rounded to the millimeter.
- Every other sector in the sectors directory is loaded when a sector opens: they feed the
  door target pickers and `issues()`. With an outdoor sector open, the outdoor sectors
  touching it are drawn read-only at their origins, so roads, walls, and tree lines can be
  lined up across a border. They cannot be selected; open a neighbor to edit it. One that
  overlaps the open sector is reported in `issues()` instead of drawn.
- Vite hot-reloads editor code changes, resetting the page to the sector picker. After an
  asset-pack change, re-run `bundle-web-assets.sh` and restart Vite (the served root is a
  copy, enumerated at startup).
- On teardown, `agent-browser close` and stop Vite. The sectors directory keeps your edits.
