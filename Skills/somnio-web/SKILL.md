---
name: somnio-web
description: "Serve the Three.js browser client locally against the dev server and drive it with agent-browser — log in, walk, screenshot, and read world state headlessly. Use when the user asks to run, open, test, or screenshot the web/browser client, to verify a gameplay or UI change in the browser, or before starting any Vite here, probes included."
---

# Run Browser Client (Local Dev)

Serves the browser client against the local dev server and drives it with `agent-browser`.

## Step 1: Start the dev server

The client needs a running backend. Stand up the local server on port 17662 first — run the `/somnio-server` skill. When another session already holds that port, run beside it instead (see Step 2).

## Step 2: Serve the client

Node 24.17.0 or newer (the root `package.json` pins `engines`, `.nvmrc` carries the version).

Start Vite with the sandbox disabled, and restart one that was started sandboxed. A Vite inside the command sandbox misses file-change events and keeps serving its first transform of an edited module, so a reload shows stale code with no error. Before judging a change in the browser, confirm the served module carries a runtime identifier or string literal the change adds, since types and most comments are stripped: `curl -s http://localhost:17669/src/<path>.ts | grep -c '<identifier>'`. A core or protocol module is served under `/@fs/<absolute path>/packages/<pkg>/src/<path>.ts` instead.

Without an asset pack the page loads and plays with placeholder models, unstyled panels, no wordmark or favicon, and no sound. To render the real world, build the served asset root from the `somnio-assets` working tree **before** starting Vite; a pack added afterwards is not served until restart. A pack built before a model was added to or renamed in the registry lacks that model, which then draws as a placeholder (the console warns `model "<stem>" unavailable`), and one built before a clip was bound plays that moment silent (`sound clip "<id>" unavailable`). So stop Vite, rebuild the pack, and start it again. The rebuild fails, naming the clip, while the `somnio-assets` checkout lacks a clip the sound registry binds, so pull it first:

```bash
SOMNIO_ASSET_SOURCE="<asset-pack-root>" SOMNIO_WEB_ASSET_DEST=packages/web/public/assets Scripts/bundle-web-assets.sh
npm ci && npm run dev --workspace packages/web
```

Vite serves on `http://localhost:17669` and proxies `/ws` to `127.0.0.1:17662`. The proxy is what matters: the client derives its gameplay endpoint from the page origin, so `/` and `/ws` have to share one. Point the proxy elsewhere with `SOMNIO_DEV_GAMEPLAY_ORIGIN`.

Another session may already hold 17662 and 17669. To run beside it, start a server of your own on a free port with a database of its own, as the `/somnio-server` skill's notes describe, then start Vite from `packages/web` with `SOMNIO_DEV_GAMEPLAY_ORIGIN=http://127.0.0.1:<server port> npx vite --port <port> --strictPort --bypass-lock`. `--strictPort` makes a taken port fail rather than move Vite to the next one, which would leave the page you open served by the other session's Vite. Two dev servers from one checkout share `packages/web/node_modules/.vite`, where one's dependency optimizing can wipe the other's (`deps` empty, a stale `lock/`), and Vite refuses the second unless `--bypass-lock` is given. So give yours a cache of its own: a scratch config outside the checkout that spreads `packages/web/vite.config.ts` and sets `cacheDir` to a directory beside it, passed with `--config`. Keep `--bypass-lock`, which does no harm. Use those two ports wherever a step below names 17662 or 17669, or a registration or a page lands on the other session's server.

The destination is `packages/web/public/assets` for the dev server only. Vite serves `packages/web/public` and `packages/web/` and never `dist/`, so writing the pack to `packages/web/dist/assets` leaves every model and texture missing, answered by the SPA fallback's HTML, with no error but a placeholder world. The image build uses `dist` because nginx serves that directory.

To exercise production's routing instead of the Vite proxy, run the container topology — `proxy` serves the client at `/` and routes `/ws`, `/admin`, and `/health` to the server:

```bash
mkdir -p assets
docker compose -f docker-compose.example.yml build --build-arg BUILD_VERSION=local
docker compose -f docker-compose.example.yml up --wait   # http://127.0.0.1:17669/?debug=1
```

That topology serves a production build, so `?debug=1` is required — without it `window.somnio` is undefined and every recipe below fails.

In a worktree-isolated session the harness refuses heredocs and any command containing `eval`, so no `agent-browser eval` below runs as written, the one-line ones and `eval --stdin` included. Run the same page code through `agent-browser wait --fn '<expression>'` instead, minding where it differs from `eval`:

- It takes one expression. A top-level `;` statement list never runs and times out after 25 s, so chain steps with commas or put the statements inside an IIFE.
- It re-runs the expression until the value is truthy, so end a comma chain with `, true` and have an IIFE return something truthy. An expression that ends falsy repeats its side effects until the 25 s timeout.
- It runs the expression twice per call, so a key press, a tap, or Hide the tab's swap of `requestAnimationFrame` would happen twice. Run side effects once by memoizing them on `window`, `wait --fn '(window.__r ??= (async () => { /* steps */ return true })())'`, and clear the key with `wait --fn '(delete window.__r, true)'` before running that recipe again.
- It prints the value as JSON, so `wait --fn 'window.__result'` reads a stashed result back. Wrap it in `JSON.stringify` when the result may be falsy, so the read does not poll.

A long script goes in a file holding one IIFE, passed as `wait --fn "$(cat file.js)"`. Keep that file in a directory of your own under `/private/tmp/claude-501/`, since a command naming the session scratchpad path trips the worktree guard.

## Step 3: Create an account

Register through the UI: click "If you don't have an account, click here!", fill the email and both password fields, then submit. The account's characters, each with a name and a people, are made on the character card after login (Step 4). The email must look like an address (one `@`, a dot in the domain), and `example.invalid` addresses do. A successful sign-up returns to the login overlay with the email and password already filled in.

Re-snapshot after every overlay change — the refs are per-snapshot, and typing against stale refs from the previous overlay silently fills the wrong fields.

To skip the UI entirely, register over the wire instead: open a WebSocket to `ws://127.0.0.1:17662/ws`, receive the hello frame, then send `{"tag":"register","payload":{"email":"...","password":"...","passwordRepeat":"..."}}` (password ≥ 8 UTF-8 bytes; expect `{"tag":"registerResult","payload":{"result":"ok"}}`, or `emailExists` for a taken email).

To make a character, send `{"tag":"login","payload":{"email":"...","password":"..."}}` on the same socket, wait for the `characters` frame, then `{"tag":"createCharacter","payload":{"name":"...","people":"vigils"}}` (`people` is one of `vigils`, `sopors`, `umbrae`, `lumina`). A created character is answered with the new `characters` list, then `{"tag":"characterResult","payload":{"result":"ok"}}`. A character's name goes through the name policy and is unique among all characters, whatever their account. An account holds at most four.

## Step 4: Open the client and log in

```bash
agent-browser open 'http://localhost:17669/'
agent-browser wait --fn 'document.querySelector(".blocking-notice:not(.hidden)") === null && window.somnio?.overlay() === "login"'
agent-browser snapshot -i          # email, password, Remember password, and Log In refs
agent-browser fill <email-ref> '<email>'
agent-browser fill <password-ref> '<password>'
agent-browser click <log-in-ref>
agent-browser wait --fn 'window.somnio.overlay() === "characters"'
agent-browser snapshot -i          # the card: a Play and a Delete per dreamer, Log Out, New Dreamer
```

That first predicate does two jobs, and both are load-bearing. The model prewarm shows a progress notice, so waiting it out is what keeps `snapshot` from running against a half-built page. And `overlay()` alone is not a readiness signal: it initializes to `login` before anything is presented, so on a host with no WebGL, or in a coarse-pointer session at an upright phone viewport, it answers `login` while the page actually shows a blocking notice in front of everything. Checking for a visible notice covers both.

A password login always lands on the character card ("Your Dreamers"), whose `connectionState()` reads `awaitingEnterSpace`. A new account has no dreamers yet, so make one first; once the account holds four, New Dreamer gives way to a note:

```bash
agent-browser click <new-dreamer-ref>
agent-browser wait --fn 'window.somnio.overlay() === "newCharacter"'
agent-browser snapshot -i          # Name, People, Cancel, Create
agent-browser fill <name-ref> '<character>'
agent-browser select <people-ref> vigils   # vigils, sopors, umbrae, or lumina
agent-browser click <create-ref>
agent-browser wait --fn 'window.somnio.overlay() === "characters"'
```

A refused name keeps the form up with the reason under the fields. Then play a dreamer from the card:

```bash
agent-browser snapshot -i
agent-browser click <play-ref>     # the Play in the dreamer's row
agent-browser wait --fn 'window.somnio.connectionState() === "attached"'
agent-browser wait --fn 'window.somnio.player() !== undefined'
```

A new character starts at the starter spawn in `EdariaLibrary`. Delete in a row opens a confirmation of its own (`overlay()` reads `'deleteCharacter'`) with Delete and Cancel. Log Out on the card returns to the login card and revokes a remembered session, as Leave Game does.

`attached` is reached on the `enterSpace` frame, the first frame of every join, which promotes the session and starts the gameplay tick. That is a little before the world is on screen. The splash veil and the wordmark go once the player's own body is placed, which is what the last wait checks. The HUD appears then too, unless the models are still loading, as on a resume. A join whose worn pieces are not all loaded yet, a cold login or resume above all, then shows the loading cover (`.loading-cover`) over the world and the HUD until the player's body is dressed, holding every world press and key meanwhile. After 3 s it says "Your gear is still loading." with a Try Again button. Before pressing anything in the world, wait for `document.querySelector('.loading-cover:not(.hidden)') === null` as well.

Checking "Remember password" stores a session token in `localStorage`, so a reload resumes without re-entering credentials. A resume skips the card and joins the dreamer played last; it shows the card only when none of the account's dreamers has been played yet, or joining the last one fails. The resume opens its socket at page load, before any `eval` runs, so to watch it start the observing session with `agent-browser --session <name> --init-script <file>`. The script is registered before the first navigation, and only when that session's browser launches. Read the `somnio.sessionToken` value from the session that issued it with `agent-browser --session <issuer> storage local`, and set it in the observing one with `agent-browser --session <name> storage local set somnio.sessionToken '<value>'`, which needs a page of the origin open there. Then close the issuing session with `agent-browser --session <issuer> close`, not Leave Game, which revokes the token. Give the server a few seconds to unregister the account before reloading the observing session; otherwise the resume retries and ends in "Du bist bereits angemeldet." / "Already logged in."

To test that retry itself, keep the issuing session connected while the observing one resumes. The retry is bounded at three retries 250 ms apart, so "Verbindung wird wiederhergestellt..." / "Reconnecting..." shows under the wordmark for under a second before the login card returns. A later `eval` finds only the card, so have the init script record `.splash-wordmark__status` as it changes and read that record afterwards. The element does not exist yet when the script runs, so poll for it or observe the whole document.

The blocks above use `fill`, which replaces a field's value, because the overlays keep field values for the page lifetime and Step 3's sign-up handoff pre-fills the login form. `agent-browser type` appends instead, which there produces doubled text and "Falsche Zugangsdaten." / "Bad credentials." on the login card.

## Debug API

`window.somnio` is read-only and exposes what the canvas cannot show. It is present in dev builds and requires `?debug=1` in production, because `entities()` reports the name and position of every peer in view.

Positions are meters in the coordinates of the current space: `x` runs east, `z` south, and an outdoor position includes its sector's origin (the North Wood lies at negative `z`). `facing` is a heading in degrees, 0 = south and 90 = east.

| Call | Returns |
|---|---|
| `connectionState()` | `'disconnected'` \| `'awaitingHello'` \| `'awaitingLoginResult'` \| `'awaitingEnterSpace'` \| `'attached'` |
| `player()` | `{ x, z, facing, gait, name }` (`name` is the character's name; `gait` is `'walk'` \| `'jog'` \| `'run'`), or `undefined` before placement |
| `walk()` | the walk under way: `{ kind: 'path', destination: { x, z }, waypoints: [{ x, z }] }` (the waypoints left, the next first; empty until the path's search has run) or `{ kind: 'steer', toward: { x, z } }` while a held press steers, or `{ kind: 'leap', end: { x, z } }` while Lunge carries the player, or `{ kind: 'autorun', heading }` (degrees) while T walks the player on, or `undefined` while the player stands, and from a door until the player is placed in the space it leads to |
| `spaceId()` | `'outdoors'` for every outdoor sector, an interior's sector name otherwise; `undefined` before the first join |
| `sectorName()` | the sector the predicted position stands in, e.g. `'EdariaSquare'` |
| `entities()` | `[{ id, kind, name, x, z, condition, people?, outfit?, posture?, rank?, trait? }]`; `kind` is `'player'` (self), `'peer'`, `'npc'`, or `'monster'`, `id` is a string (a character id, `npc:<sector>/<id>`, `monster:<n>`), `condition` is `'hale'` (full health), `'grazed'`, `'wounded'`, `'hurt'`, `'failing'`, or `'fallen'`. A dreamer carries `people` (`'vigils'`, `'sopors'`, `'umbrae'`, or `'lumina'`, whose body they are drawn in) and `outfit`, what they wear and hold, each piece `{ slot, baseId, tier, line? }`, `line` a set piece's role, in slot order with empty slots left out (`[{ slot: 'mainHand', baseId: 'sword', tier: 1 }, { slot: 'chest', baseId: 'tunic', tier: 3 }]`), both absent for an NPC or a nightmare. A dreamer posed or sheathed also carries `posture`, `{ pose?, seat?, facing?, turn?, sheathed? }`: `pose` is `'sitting'`, `'lying'`, `'pushups'`, `'situps'`, or `'seated'`, `seat` the place a seated dreamer sits on, `{ sector, placementId, place }`, `facing` the way a floor sitter sat down facing in degrees, `turn` the quarter turns (1 to 3) toward their left a sitter's body has taken from the seat's way or that facing, absent for none, and `sheathed` `true` while their hands are put away; absent while they stand with their hands drawn. An elite nightmare also carries `rank: 'elite'` and `trait`, its trait's id (`'stony'` or `'shielded'`), and a boss (the Necromancer) `rank: 'boss'` with no `trait`, both absent for any other entity; `name` stays the kind's (`'Ghost'`), while its plaque and the target frame read "Stony Ghost" |
| `energy()` | the player's own pools as last sent: `{ healthCurrent, healthMax, balanceCurrent, balanceMax, spiritCurrent, spiritMax }` |
| `lucidity()` | `{ role?, ranks: [{ teachingId, rank, practice }], study? }` as last sent |
| `quests()` | the quest log as the last `quests` frame said, in its shape: `{ active: [{ questId, progress, definition? }], done: [questId], bounties: [{ day, land, monsterKind, objective, count, reward: { coins, gear? } }] }`. `progress` holds a count for each objective in order (a `visit` or a `reach` is 1 once met), `definition` is a bounty's, and `bounties` are the day's, `gear` only on one that pays an uncommon item. A quest id is a committed one (`'newcomer-errand'`, `'word-for-memor-fighter'`, `'word-for-memor-healer'`, `'word-for-memor-mystic'`, `'restless-graves'`, `'cracked-skulls'`, `'into-the-crypt'`, `'fighter-trial'`, `'healer-trial'`, `'mystic-trial'`, `'follow-through-task'`, `'drawing-back-task'`) or a bounty's, `bounty:<day>:<land>:<kind>:<objective>`. A quest this build does not know is left out |
| `questMarkers()` | `[{ carrierId, marker, screen }]`, each carrier in view that shows the player a mark: `marker` is `'turnIn'` (a gold ?, one of theirs ready to turn in there), else `'offer'` (a gold !, a quest they may take on), else `'inProgress'` (a gray ?, one of theirs not finished yet is turned in there); `carrierId` is an NPC's entity id or a fixture's carrier id; `screen` is `{ x, y }` in CSS pixels where the NPC's body or the fixture's model is drawn, or `undefined` for one not drawn. The scene draws at most 8 marks at once |
| `questTracker()` | `{ shown, listShown, folded, quests: [{ questId, title, lines, met?, returnTo? }] }`, what the quest tracker under the clock (`.hud-tracker`) says: `shown` is whether it shows at all (not with no quest held, nor while the Quest log is open, nor beside a carrier's panel or a window without room), `listShown` whether its heading shows the list (the choice kept in `localStorage` under `somnio.questTracker.hidden`), and `folded` whether a phone layout's list shows its first quest alone. `quests` is what it lists, in its order, at most three: those that moved most recently, the latest first, then the rest in the log's order. `lines` holds the lines still open as drawn (`'Visit Mercus in his shop: 0/1'`, and a run met in part such as `'Meet Pugnax and Sana in their halls: 1/2'`), and `met` counts the lines met (`'2 done'`), absent while none is. A quest done has empty `lines` and reads `returnTo` (`'Return to Libus.'`) instead |
| `fixtures()` | `[{ id, service, x, z, screen }]`, the fixtures of the sectors the client holds: `id` is the carrier id (`'fixture:EdariaSquare/fixture-1'`, the bounty board), `service` what it carries (`'bountyBoard'`), `x`/`z` its placement's center, where speaking distance is measured from, and `screen` `{ x, y }` in CSS pixels on its drawn model, where a press picks it, or `undefined` for one not drawn |
| `seats()` | `[{ sector, placementId, place, x, z, facing, entries, turns, takenBy, screen }]`, the places to sit in the sectors the client holds, a bench's two and a chair's, a stool's, or an armchair's one: `x`/`z` the point a sitter's hips come over, where a seated dreamer's position stands, `facing` the way a sitter looks in degrees, `entries` `[{ x, z }]` the clear points of the ring round the seat a dreamer stands at to sit, in the order a `stand {entry}` counts them (a stool's left and right, behind and the back corners, then in front and the front corners; a chair's the same but behind and its back corners, which its backrest closes; an armchair's front alone, its arms and back closed; a bench place's own end, the corner behind it, behind and in front of the place, the corner in front of its end, and last the far end past the other place; a side's or an end's point lies level with the place, or further back along that side where that is not clear; a `takeSeat` is taken within 0.05 m of one), `turns` the quarter turns (1 to 3) toward their left from `facing` a sitter's body may take there (a stool's every way, a bench place's its own end and the back, a chair's and an armchair's none, each only where the legs have room), `takenBy` the id of the dreamer sitting there or `undefined`, and `screen` `{ x, y }` in CSS pixels at the place's point on the seat, where a press picks the place, or `undefined` for one not drawn or covered (a sitter's body, say). A press at `screen` walks the player to the entry with the shortest path and seats them there, or shows "Seat taken" over a place `takenBy` names or one whose every entry passes a place taken. A seated player's walk stands them up onto the entry nearest where they walk (see "Posture, emotes, and seats" in `packages/core/AGENTS.md`) |
| `doors()` | `[{ sector, doorId, screen }]`, the doors of the sectors the client holds, each by its sector and its id (`'EdariaSquare'`, `'to-edarialibrary'`), with `screen` `{ x, y }` in CSS pixels on its press region, where a press picks the door, or `undefined` for one not drawn or covered at every point tried (a body standing in the doorway, say). The region is the door's trigger widened 0.6 m each side. For a door whose arrival point lies south or east of its doorway, toward the camera (every outdoor door, and the crypt's door to the burial chamber), it stands up to 2.2 m, the doorway as drawn. For any other it is that strip of floor alone |
| `inventory()` | what the player carries as last sent, in the `inventory` frame's shape: `{ coins, equipped: [{ slot, item }], bag: [{ place, item }] }`, worn items in slot order and the bag in place order (`place` 0–23, the cell `[data-place="<place>"]` of the Character window), each item `{ id, baseId, tier, rarity, line?, affixes: [{ affixId, value }] }`, `line` the role whose set an Epic is a piece of. An item this build does not know is left out |
| `characterBody()` | `{ left, top, width, height, turnDegrees }`: the rect in CSS pixels where the Character window draws the player's live body, and how far a drag (or the slow sway after one rests) has turned it from its usual three-quarter view; `undefined` while the body is not shown (the window closed, or another tab) |
| `winded()` | whether the player's balance gave out, which holds them to `walk` |
| `running()` | whether Run is on |
| `engaged()` | whether slot 1 is on |
| `engageAction()` | what slot 1 does at the target: `'attack'` or `'mend'` (also at a fallen dreamer, where the slot reads Raise), or `undefined` while it cannot be switched on |
| `servicePanel()` | the id of the carrier whose panel is open: an NPC's entity id (a master, the shopkeeper, or a quest giver such as Libus or Memor) or a fixture's carrier id (the bounty board); `undefined` while none is open |
| `target()` | the id of the entity the player has targeted, the player's own id included, or `undefined` |
| `gazeLocked()` | whether the player's facing is locked on their target: the facing held (not freed with F), and a target other than themselves, in view and not driven off. A nightmare is faced walking and standing, another dreamer or an NPC only standing, and it reads `true` for either |
| `queue()` | the ids of the nightmares lined up behind the target, in the order they are taken up; `[]` with none |
| `vitals(entityId)` | the share of the target's health (0–1): as the server last sent it (two decimals), or from the player's own pools when they are their own target. `undefined` before the first `vitals` frame and for anyone but the target |
| `abilities()` | the belt's slots after slot 1, in its order: `[{ abilityId, usable, cooldownSeconds }]`, one per ability the player has learned. `usable` is whether the server would act on it now but for its cooldowns; `cooldownSeconds` is what is left of the cooldown its slot waits on, its own or the global one, whichever ends later, `0` while none runs |
| `effects(entityId)` | `[{ effectId, seconds }]`, the effects the server last sent of the player or of their target, with the seconds each has left (`seconds` is absent for one lasting as long as its holder); `[]` for anyone else |
| `channel(entityId)` | `{ abilityId, seconds }`, the channel the server last showed that entity has under way (Deep Mend), with the seconds it has left; `undefined` while none runs. The player sees their own, everyone in view sees one start and end, and a dreamer who targets the caster mid-channel is sent the rest |
| `raise(entityId)` | `{ healerNames, seconds }`, the raise under way on that fallen dreamer as its last `raising` snapshot states it: the Healers holding on whose names the client knows, and the seconds left at their pace; `undefined` while none runs. Everyone who sees the fallen dreamer's sector is sent it |
| `sensed()` | `[{ name, x, z }]`, where each other fallen dreamer in the space lies, nearest first, as the server last told a player who senses the fallen (a Mystic with Sense the Fallen); `[]` for anyone else and after each join until the first `sensed` frame |
| `telegraphs()` | `[{ id, kind, casterId, x, z, radius, seconds }]`, the circles a nightmare in view has telegraphed and not yet struck (`kind` is `'wail'`, the Necromancer's: 4 m round where it stood, striking 2.5 s after it begins), with the seconds left before each strikes. One leaves the list as it strikes, or once its caster is driven off or leaves view; `[]` after each join until a `telegraph` frame. A dreamer standing in the circle as `seconds` reaches 0 loses 45 health; step out (center more than `radius` from `x`, `z`) before then |
| `loot()` | `[{ lootId, kind, baseId?, tier?, rarity?, line?, monsterKind?, shared, x, z, label, model }]`, the drops lying on the ground for the player as the server last said, oldest first; `kind` is `'item'`, with the item's `baseId`, `tier`, and `rarity`, and an Epic's `line` (armor and jewelry lie as their design at that tier, a set piece as its line's), or `'trophy'`, with the `monsterKind` that left it (`'skeleton-warrior'` for a cracked skull). A trophy lies as its kind's model; `shared` is `true` for an item a dreamer dropped for anyone, `false` for a drop of the player's own; `label` and `model` are `{ x, y }` in CSS pixels where the drop's name and the middle of its lying model are drawn, where it lands even while a throw still has it in the air, or `undefined` for one not drawn (a base this build does not know, or one waiting for a marker past the 16 drawn), and `model` also while the drop's model is not loaded (the name alone is drawn then). `[]` after each join |
| `screenPoint(entityId)` | `{ x, y }` in CSS pixels where that entity's body is drawn on the page (a fallen body where it lies), or `undefined` |
| `groundScreenPoint(x, z)` | `{ x, y }` in CSS pixels where that point of the space is drawn on the ground a body there would stand on (a walk surface's top, else the floor), or `undefined` before the first join. A point outside the canvas's rect is off screen |
| `chatHistory()` | the session's chat lines as localized strings; the greeting the chat shows above them is not included, so the result is `[]` until the first line arrives |
| `placeholderObjectCount()` | objects still rendering a placeholder model; `0` when there is no scene at all |
| `cameraScale()` | vertical half-height of the orthographic frustum (7 at the default zoom, 14 m shown top to bottom), or `undefined` with no scene |
| `overlay()` | `'login'` \| `'registration'` \| `'characters'` (the card) \| `'newCharacter'` \| `'deleteCharacter'` \| `'about'` \| `'updateRequired'` \| `'options'` \| `'gameMenu'` \| `'logOutOtherBrowsers'` \| `undefined` |
| `zoomFactor()` | session zoom, 0.78–1.4; the camera's half-height is 7 divided by it |
| `splashShot()` | the id of the splash shot playing behind the pre-login screens (`'town'`, `'follow-dreamer'`, ... `'time-lapse'`), or `undefined` while none plays |
| `frameStats()` | what the last 300 frames cost (about 5 s): `{ frames, fps, intervalMs, scriptMs, partsMs, drawCalls, drawCallsMax, triangles, programs, canvas }`. `intervalMs` (between frames, by their `requestAnimationFrame` timestamps) and `scriptMs` are `{ p50, p95, max }` in milliseconds. `partsMs` is each part's mean (`session`, `layout`, `hud`, `scene`, `world`, `portraits`, `overlays`), which together make the script. `drawCalls` and `triangles` are a frame's mean, and `drawCallsMax` the most draw calls any one frame made, the sun capture's and the portraits' renders included. Outdoors by day every window holds a frame that captures half a sun snapshot, so `drawCallsMax` reads one. Hold it to the frame budget's 350, except by the east gate, where such a frame reaches about 400 (see "Frame budget" in `packages/web/AGENTS.md`), and in a window that holds a reveal or the first frame back from a hide of 4 s or more, whose whole capture falls outside the line. `programs` is how many shader programs three holds, and `canvas` is `{ width, height, pixelRatio }` of the drawing buffer, both as of the last frame. `undefined` until a second frame is drawn |
| `sounds()` | `{ live, hidden, running, gains, scheduled, places }`, what the sound plays. `live` is whether the engine plays at all (from the player's body placed until the session ends, so `false` behind the splash and the pre-login cards), `hidden` whether the tab is, and `running` whether the `AudioContext` runs, which it does only after a press. `gains` is `{ master, visibility, effects, ambience, music }`, each bus's gain now, or `undefined` where Web Audio is missing. `scheduled` is the last 32 cues the engine scheduled, oldest first: `[{ cueId, clipId, startAt, landsAt, rate, gainDb, pan }]`, `startAt` and `landsAt` in the context's seconds. A cue asked for while the engine cannot play, or whose clip is still decoding, is skipped and not listed. `places` is each place voice, its beds then its tracks: `[{ clipId, gain, fade, currentTime?, paused? }]`, `gain` its fader's, `fade` `'in'`, `'steady'`, or `'out'`, and a track's element's `currentTime` and `paused` |

`<html data-somnio-build>` carries the build stamp (`somnio-web <version>`) with no `?debug=1` gate, so any loaded page identifies its build. It is set by `main.ts` once the bundle runs, not baked into the served HTML — read it with `agent-browser eval 'document.documentElement.dataset.somnioBuild'`, since `curl` of the same URL returns a bare `<html lang="en">`.

## Recipes

**Walk.** A press on the ground walks the player: a tap walks along a path to where it landed, and a press held past 180 ms or moved more than 12 px steers. Drive it with pointer events at a page point: `groundScreenPoint(x, z)` is where a point of the space is drawn, the inverse of the pick the client runs on a press. Send the `pointerdown` to the canvas and the `pointerup` to `window`, both with the point's `clientX`/`clientY`, and give them `pointerId: 1` and `isPrimary: true`. A constructed event defaults to `isPrimary: false`, and the client clears a press whose `pointerup` it never saw only on a primary `pointerdown`; without it, one stray press left down turns the next into a pinch, which walks nowhere. `agent-browser click` takes a selector, not coordinates, so it cannot be aimed at the ground.

A tap is the down and the up in one `eval`, so no frame runs between them to make it a hold. The path is searched on the next frame, so `walk()` reads a path with no waypoints until then, and `undefined` again once the player stands, at the goal or at the nearest point toward it they can reach:

```bash
agent-browser eval --stdin <<'JS'
(async () => {
  const goal = { x: 12, z: 6 }   // in the space's coordinates, on screen
  const canvas = document.querySelector('canvas')
  const at = window.somnio.groundScreenPoint(goal.x, goal.z)
  const rect = canvas.getBoundingClientRect()
  if (at === undefined || at.x < rect.left || at.x > rect.right || at.y < rect.top || at.y > rect.bottom) return { offScreen: at }
  const init = { clientX: at.x, clientY: at.y, button: 0, buttons: 1, pointerId: 1, isPrimary: true, bubbles: true }
  canvas.dispatchEvent(new PointerEvent('pointerdown', init))
  window.dispatchEvent(new PointerEvent('pointerup', { ...init, buttons: 0 }))
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  await sleep(100)
  const planned = window.somnio.walk()
  for (let waited = 0; window.somnio.walk() !== undefined && waited < 10000; waited += 100) await sleep(100)
  const after = window.somnio.player()
  return { planned, walk: window.somnio.walk(), after, away: Math.hypot(after.x - goal.x, after.z - goal.z) }
})()
JS
```

A `pointerdown` dispatched on the canvas reaches it even where a panel covers that point, which a real press could not; check `document.elementFromPoint(at.x, at.y)` is the canvas when the case is about what a player can reach. The view shows 14 m of ground top to bottom at the default zoom, so walk further in several taps, each at a point still on screen. A tap on a body walks the player to it and acts there instead (see the next recipe), so aim beside one. A press on the ground drops a green ring there, which follows a held press and stays at the walk's destination after the up, lifting away when that walk ends or the next press lands; only a screenshot shows it.

The gait is a jog at 2 m/s. Run (3 m/s) is a toggle, and `running()` reports it. Switch it with the Run button at the end of the belt (`.hud-slot--run`, or `.hud-orb--run` at the end of the thumb's arc on a phone layout), or with a `keydown` on `window` with `key: 'r'` while no overlay is up and the chat field is not focused, and no Alt, Ctrl, or Cmd is held. A winded player walks at 1 m/s whatever it says. The facing is held by default, whatever the cursor does. With no target the player faces the way they walk and keeps that facing once they stop. With a nightmare targeted they face it walking and standing, and a dreamer or an NPC only while they stand (next recipe). F frees it (next recipe). Freed on a mouse, the player faces what lies under the cursor, walking and standing: another body's feet, else the ground point a press there would steer to, and over their own body the way they walk. The press and every `pointermove` over the canvas set that point. The cursor stays where it last was on the page while the camera follows the player, so a freed player walks a turning path partly sideways or backwards, and slower. Send a `pointermove` (with `buttons: 0`, and no press down) toward where a freed player should face. On a phone layout a freed player faces the way they walk.

To steer, keep the press down. The camera follows the player, so the ground under a still pointer moves on ahead of them, and they walk on in that direction for as long as it is held, like a stick. On the `pointerup` they walk on along a path to the ground under the pointer then. A `pointermove` while the press is down needs `buttons: 1` and the press's `pointerId`: a constructed event defaults to `buttons: 0`, which reads as the press having come up.

```bash
agent-browser eval --stdin <<'JS'
(async () => {
  const self = window.somnio.player()
  const at = window.somnio.groundScreenPoint(self.x + 3, self.z)   // 3 m east of the player
  const init = { clientX: at.x, clientY: at.y, button: 0, buttons: 1, pointerId: 1, isPrimary: true, bubbles: true }
  document.querySelector('canvas').dispatchEvent(new PointerEvent('pointerdown', init))
  await new Promise((resolve) => setTimeout(resolve, 2000))
  const steering = window.somnio.walk()   // { kind: 'steer', toward }
  window.dispatchEvent(new PointerEvent('pointerup', { ...init, buttons: 0 }))
  return { steering, after: window.somnio.walk(), moved: window.somnio.player().x - self.x }
})()
JS
```

A press on the player's own body passes through them to whatever the usual pick order finds behind them (see "A press on the play field" in `packages/web/AGENTS.md`), so on the ground a tap walks there and a hold steers. It never targets them, since their own frame does. A walk ends at a fall, a correction, and an overlay, but not at chat focus. A tapped path that ends at a door takes it, and one that only passes a door walks on through its trigger.

A tap at a door's `doors()` `screen`, sent as above, takes that door from wherever the player stands. From inside the trigger it asks at once. From anywhere else it walks them toward a point 0.45 m out from the doorway, and the walk asks for the door as it enters the trigger, where the player stops. A press on a door refused before always asks for it again. A plain walk back in asks again only once one of its steps has landed outside the trigger, which depends on how the frames fall, so press the door to retry. A door's press region is picked before the ground, so a tap at a `groundScreenPoint` in it takes the door instead. That covers anywhere in a door's trigger or up to 0.6 m beside it, and for a door whose region stands upright (see `doors()`), also the ground just behind its doorway. Aim a walk away from a doorway unless it should take the door.

A press held through a door steers on: `walk()` reads `undefined` from the door until the player is placed in the new space, then `steer` again toward the ground under the pointer there. A loop that walks toward a point has to stop tapping as soon as `spaceId()` changes. Otherwise a path that ends at a door, or a steer into its trigger, takes the player through, and the loop goes on tapping by the old space's coordinates and can walk straight back out. `player()` reads `undefined` during that join, so guard every read.

**Pick up a drop.** A nightmare driven off may leave each dreamer who shared it a drop of their own (by `DROP_ODDS`: one roll at three in ten from an ordinary one, two at one in two from an elite, and four at nine in ten from the Necromancer, at least four in five of them a base their role can use), seen by them alone: the item's own model, bursting out of the nightmare as the blow that drove it off lands, in a high, spinning arc over 0.65 s to 1 to 2 m from where it stood, several drops fanned round it, lying on the ground with its name under it on screen in its rarity's color (common white, uncommon green, rare blue, epic purple), a faint glow under an uncommon, a rare, or an epic one, and a beam in its color rising from a rare or an epic one. A tap at `loot()[i].model` or `.label`, sent as in the walk recipe, walks the player into 1 m of the drop and picks it up on arriving: the drop leaves `loot()`, it lands in the bag, and the chat says "Courier Straw Hat picked up." (a cap's name at tier 1). A body standing on the drop covers its model, so a press there selects the body; press the name instead. A right press on a drop does nothing. A press on the ground on the way drops the pick-up, and a full bag says "Your bag is full.", shows "Bag full" over the drop for 1.8 s, and leaves the drop lying. A drop lies until the player logs out: it waits through doors and wakes and is in `loot()` again, with no pop, on coming back into its space. Past 50 drops across the world the oldest goes.

**Stage drops without a fight.** A check of how the client shows or gathers the player's own drops, such as the pickup key's queue, need not drive nightmares off for them. Capture the shell as "Frame time" below does, and for each drop call `shell.controller.dispatch({ tag: 'loot', payload: { lootId, x, z, contents } })`, `contents` as in the Drops bullet of "Render a staged scene without a server", with no `shared`, so it lies as the player's own. That call is the entry the socket's decoded frames take, so the session, the scene, and `loot()` take it as a real drop. Give each a `lootId` of lowercase letters, digits, and hyphens (`'stage-1'`), as a real one is: the walk sends it back in `pickUp`, which the server decodes by the wire's id rule, and any other id closes the socket. The server never laid it, so it never answers the walk's `pickUp`: the drop stays lying until the next join or space, and G takes it again once its 2 s wait for an answer (`PICKUP_ANSWER_MS`) runs out. G gathers only drops within 10 m of the player (`PICKUP_KEY_REACH_METERS`).

**Stage a leap without a fight.** A check of what a leap holds back, such as the pickup queue's walk to its next drop or the queue's walk to its next nightmare, need not give a Fighter Lunge and find a nightmare. Capture the shell as "Frame time" below does, and call `shell.session.predictor.leapAt({ x, z, radius }, meters, metersPerSecond)`: the player leaps as Lunge carries them toward a body of `radius` at that point, stopping in contact with it after at most `meters`, and `walk()` reads `{ kind: 'leap' }` until they land. Put the point at least `meters` plus both radii away for the whole length. Order the steps as play does: Lunge's key takes the player's movement and empties the pickup queue, so start the leap first and press G during it, while a queue behind a target survives the key and may be lined up before. A leap of 3 m at 2 m/s lasts about 1.5 s, so run the leap, the frames it should hold back such as a `lootGone`, and the reads in one script rather than separate `agent-browser` calls. It sends no `useAbility`, so the server paces the moves reported through the leap by the gait they carry: keep `metersPerSecond` at 2 or under, a jog's pace. Use a real Lunge for anything the ability itself does, such as its hit.

**Drop an item for someone.** Open the Character window and drag a carried or a worn item out of it onto the world (see the drag recipe below), or, on a finger's layout, tap a carried item to open its card and press Drop (left of Equip; the Moonstone and worn items have none). Over the world the ghost says "Drop". A worn item goes in the one `dropItem`, whatever room the bag has. The Moonstone stays: over the world its ghost says "Stays with you", and letting it go there says "This stays with you." The item leaves the bag or its slot, and the chat says "Courier Straw Hat dropped." The player turns to the throw and plays `Throw`. Every session whose view covers that sector sees the item leave their hand a quarter of a second later (a held weapon, shield, or focus stays in the hand until then and flies from exactly where it was held), arc over 0.45 s, show its name as it lands, and hop once.

It lands 1 m from where the player stood, short of a wall in the way. It heads toward what lies under where the drag let it go, or for Drop under the cursor's last point over the world on a mouse (a finger throws the way the player faces). What lies there is a body's feet or the ground. It lies there for 15 minutes with `shared: true` in `loot()`. Its `loot()` points are where it lands throughout, so read them after the flight for a screenshot of it lying; to film the flight, take screenshots about every 0.1 s from the release. Under reduced motion, or in a tab hidden for 1.5 s, it lies there at once. A second session standing within 1 m picks it up with the pick-up recipe, its stat lines intact, and it leaves every session's `loot()`; the first to ask takes it. It stays on the ground when the dropper leaves, and a server restart loses it.

A bot from "More players without more browsers" picks a dropped item up from where it stands with `send('pickUp', { lootId })`, taking `lootId` from the `loot` frame it is sent, so throw the item to land within 1 m of the bot rather than stepping the bot onto it. A `move` onto the drop's point can be refused with a `correction`, which the bot logs as "step refused", since a drop may lie nearer a wall or a prop than a body can stand, or the step cross one. A `pickUp` from out of reach is dropped silently.

A drop picked up is gone on the first frame after its `lootGone` arrives, and any other drop that goes fades for about 0.5 s, unless motion is reduced or the tab stalled, when every drop goes at once. To tell the two apart, capture the shell as the "Frame time" recipe does, and on every `requestAnimationFrame` count the visible meshes under `shell.scene.scene.getObjectByName('somnio-loot')` with `traverseVisible`. Line those counts up against when each `lootGone` arrived, recorded by an `onmessage` wrapper installed before login as "More players without more browsers" describes. Read `performance.now()` in both places rather than the callback's timestamp, which can come before a handler's reading.

**Equip from the Character window.** Open it with C or I, or the Character button (`.hud-menu`, right of the Spirit globe; its tip says "Character" and "C"). On a mouse, `agent-browser dblclick` a carried item (`[data-place="<place>"] button.hud-item`), or right-click it, to wear it; a single click does nothing. On a finger's layout a tap opens its card (`.hud-item-card`) with Drop and Equip. Do this away from Mercus: while his shop is open, the same gesture on a bag item he buys sells it, and a finger's card adds Sell. `inventory()` then lists it under `equipped` with its slot (a bracelet on `bracelet1` or `bracelet2`, whichever is free, else `bracelet1`), whatever the slot wore before takes the item's bag place, the doll's `[data-slot="<slot>"] button.hud-item` shows it, and `energy()`'s maxima and the globes follow its stat lines. A weapon or an off-hand item shows in the dreamer's hand at once. A piece of armor or jewelry shows on their body once its worn piece has loaded and the body is dressed again. Both show in the window's body, in the world, and in the portraits. Every other player in view reads it in their `entities()` entry's `outfit` once the `outfit` frame arrives. A move inside the bag sends none. A double click on a worn item, or Unequip on its card, puts it at the bag's first free place, and is refused while the bag holds 24 (the card's button disabled, a mouse's gesture answered by "Your bag is full." beside the slot). Equipping or unequipping the Moonstone or a wand changes what slot 1 and the belt can do at once, so check `engageAction()` and `abilities()` after it.

**Drag an item.** A drag is real pointer events: `agent-browser mouse move` to the item's center, `mouse down`, a few `mouse move`s past 4 px (12 px for a finger) toward the target, `mouse up` over it, in one `agent-browser batch`. A ghost of the item follows the pointer at the offset it was taken at. Let go on another bag place to move it there (`moveItem`; onto an occupied place the two swap, read the places from `inventory().bag`), on a slot its base fits to wear it there (both bracelet slots light up for a bracelet, and a bracelet dragged from one bracelet slot to the other moves there), and a worn item on a bag place to put it away there (or swap it with the item there when that one fits the slot). A slot the base does not fit shows "<slot> only" under the ghost and, on letting go, shakes beside "Fits only the <slot> slot.". Held 450 ms over a tab, a carried item opens it. Drag the body (`.hud-body`, `characterBody()`) sideways to turn it, which turns only that view: `characterBody().turnDegrees` follows, holds 3.5 s, and then sways slowly round it.

**Select, and slot 1.** A left press on a body makes the entity the target (`target()`): a ring marks it, its plaque draws over every other and through the world, and the target frame at the top center (`.hud-unit--target`) shows its portrait, its name, and a bar of its health, from `vitals(id)`, with its condition only in the frame's `aria-label` ("Target, wounded"). On an NPC it walks the player up beside it and asks it to go on past its greeting (`interact`) as they first come within speaking distance (2 m), which opens its panel when it carries a service (a master, Mercus), or while it shows the player a quest marker (Libus, Memor). On a body slot 1 can act on it holds the facing on it, switches slot 1 on, and walks the player into reach, following the body until they first stand in reach (see below). A right press only selects (see below). A press on a dreamer's name in the Players window (`.hud-list__select`) targets them while they are in view. A press on the player's own frame (`.hud-unit--self`, top left) or their own name there makes them their own target. A press on the ground keeps the target.

Bodies are picked by shape, before the ground, within a capsule as wide as the body's model reaches across the ground in its idle pose, measured for each entity and never narrower than its radius (at least 0.6 m on a coarse pointer), so aim at `screenPoint(id)`, where the body is drawn, a fallen body where it lies:

```bash
agent-browser eval --stdin <<'JS'
(() => {
  const canvas = document.querySelector('canvas')
  const npc = window.somnio.entities().find((e) => e.kind === 'npc')
  const at = window.somnio.screenPoint(npc.id)
  const init = { clientX: at.x, clientY: at.y, button: 0, buttons: 1, pointerId: 1, isPrimary: true, bubbles: true }
  canvas.dispatchEvent(new PointerEvent('pointerdown', init))
  window.dispatchEvent(new PointerEvent('pointerup', { ...init, buttons: 0 }))
  return { npc: npc.id, target: window.somnio.target() }
})()
JS
```

The ✕ on the target frame (tooltip "Clear target") clears the target and the queue behind it; a press on the frame itself does not. Escape clears it, and the queue with it, once nothing the HUD has open is left to close, no carrier's panel is open, and no walk, autorun, follow, or pickup queue is under way, a press held on the ground that steers excepted (see Notes). A walk stops where the player stands, after what stands open, so with nothing open `walk()` reads `undefined` after one Escape.

A left press on a body slot 1 can act on (the recipe above, at a nightmare, or at a dreamer for a Healer with the Moonstone) holds the player's facing on it, freed or not, switches slot 1 on, and walks them toward it: up beside it, into touch (0.85 m center to center for a Ghost or a dreamer), even for Mend, which reaches 3 m. `engaged()` reads `true` and `walk()` shows the path. `gazeLocked()` reads `true` too and the target frame's `aria-label` ends "facing locked". At a dreamer the Healer faces them only on a tick they do not travel, so they walk up facing the way they walk and turn to the dreamer as they stop. The walk is aimed again whenever the body has moved 0.5 m, and ends the first time the player stands in range, or where they stand once the nightmare is driven off. From within range the press acts at once. At another dreamer slot 1 cannot act on it walks the player up beside them all the same, and at any other body slot 1 cannot act on (a nightmare while the Healers' trial is held) it only selects. The press ring (`showPressMarker`/`liftPressMarker` on the scene) drops on the body a press walks to, follows it, and lifts as the walk ends.

The target's ring tells the lock and slot 1 apart: green while slot 1 is off and gold while it acts, a reticle with four ticks pointing in while `gazeLocked()` reads `true`, on a dreamer or an NPC too, and a plain ring while the facing is freed.

A `pointerdown` with `pointerType: 'touch'` or `'pen'` on a body acts on its `pointerup` within 400 ms, and only selects once it has rested that long. A recipe's `init` without a `pointerType` acts as a mouse does, on the `pointerdown`.

A right press only selects: a `pointerdown` on the canvas at `screenPoint(id)` with `button: 2, buttons: 2, pointerType: 'mouse'` (no `pointerup` needed) targets that body without walking and leaves slot 1 as a change of target does. With the facing held, the player turns to a nightmare at once, and to a dreamer or an NPC only while they stand: walking, they face the way they walk. One on the target changes nothing. One on the ground clears the target and the queue, and so does one on the player's own body where the ground lies behind it. One without `pointerType: 'mouse'` is ignored. A right press made while the left button is held, as during a steer, fires no `pointerdown`. Send a canvas `pointermove` at `screenPoint(id)` with `button: 2, buttons: 3, pointerType: 'mouse'` and the held press's `pointerId` instead, adding the `pointerType` that the steer recipe's `init` lacks.

A left press on the ground walks with the lock kept, so the player backs away from a targeted nightmare still facing it, at half pace, while from a dreamer or an NPC they walk off facing the way they walk, at full pace. `gazeLocked()` reads `false` once there is no target to face: cleared, out of view, driven off, left in another space, or the player themselves.

The lock's toggle frees the facing or holds it again, and leaves the target and slot 1 alone. It is `.hud-slot--lock` before Run, `.hud-orb--lock` beyond Run on a phone layout, or a `keydown` on `window` with `key: 'f'` under the same conditions as `Digit1`. It is always enabled, with nothing targeted too. Its `aria-pressed` reads `true` while the facing is held, which is the default. Freed, `gazeLocked()` reads `false` even with a target, and the player faces the cursor on a mouse and the way they walk on a phone layout (see the walk recipe). The freed facing lasts through doors until a left press on a body slot 1 can act on, Tab onto a nightmare slot 1 can attack, Q with no target, a strike that targets the player, or the queue taking up its next nightmare holds it again.

A nightmare's strike, hit or miss, at a player standing still with nothing targeted makes it their target: `target()` reads its id, `gazeLocked()` reads `true`, and `engaged()` reads `true` where slot 1 can attack it (a roleless player holding the Healers' trial gets the target with `engaged()` `false`). Standing still means no walk under way (`walk()` `undefined`), no press held, no body being walked up to, and no door being taken. A player walking or steering is left alone, so `target()` stays `undefined`. The first blow wins.

On a mouse, Shift with a left press on a nightmare queues it behind the target: add `shiftKey: true` and `pointerType: 'mouse'` to the press's `init`. `agent-browser`'s own mouse carries no held Shift: a `keydown Shift` before its press still lands as a plain press. For a real Shift-click, send CDP `Input.dispatchMouseEvent` (`mousePressed`, then `mouseReleased`) at `screenPoint(id)` with `button: 'left'`, `clickCount: 1`, and `modifiers: 8`, through the CDP route "Throttle and sample" describes. Only a nightmare slot 1 could attack queues. `queue()` lists them in order, each with a faint ring at its feet in the target ring's color, and a dotted trail runs on the ground from the target through them; only a screenshot shows the rings and the trail. Shift on a queued one takes it off the queue, on the target does nothing, and with no target acts as a plain press. With a target, Shift on a nightmare slot 1 cannot attack does nothing. Shift on anything but a nightmare does what a plain press does.

Tab and Q order the nightmares by the ground under the cursor's last place over the canvas. A canvas `pointermove` or left press sets that place, and nothing clears it, so aim before each key: send a `pointermove` with `buttons: 0` and `pointerType: 'mouse'` at a `groundScreenPoint`, then a `keydown` on `window` with `key: 'Tab'` or `key: 'q'` under the same conditions as `Digit1`. They aim along `player().facing` only on a page that has seen neither, or with the aim within 1.5 m of the player, as a `pointermove` at `groundScreenPoint(player().x, player().z)` puts it. Tab makes the next nightmare on screen the target without walking, holding the facing and switching slot 1 on only where slot 1 can attack it. Q takes only a nightmare slot 1 can attack. With a target it adds the next one to `queue()`. With no target, or only the leader the player follows targeted, it makes that nightmare the target without walking, so `walk()` reads what it read before, autorun included. To stage that follow, start a bot from "More players without more browsers", give it a right press, and send `/follow` from the chat.

When the target is driven off or leaves view, the first one still queued becomes the target in the same frame, with `gazeLocked()` and `engaged()` `true`, and `walk()` shows the walk to it unless autorun, the pickup queue, Follow, or a press held on the ground moves the player. Where the player cannot act then (an overlay, a fall) or is taking a door, the queue is cleared. A queued nightmare leaving view, driven off, or no longer one slot 1 can attack leaves `queue()`. Escape at its target step, the ✕, a right press on the ground, a plain left press on another body, a fall, and a door clear `queue()`; walking, steering, and a right press on a body keep it. A phone layout has no queue.

Slot 1 acts on the target: the first slot of the belt (`.hud-slot--act`; the big `.hud-orb--act` under the right thumb on a phone layout), or a `Digit1` keydown on `window` under the same conditions as R: `window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Digit1', key: '1' }))`. `engaged()` reads whether it is on, and `engageAction()` what it does. The 1 key leaves the facing held or freed as it is. The button's `data-look` (`attack`, `mend`, `raise`) and its localized `aria-label` name it: Attack at a nightmare not yet driven off, with the main hand empty or holding a weapon, whatever the off hand holds; Mend at a dreamer, the player included, for a Healer with the Moonstone in the off hand; Raise at a fallen dreamer, where `engageAction()` still reads `'mend'`. It is disabled at anything else. The slot and the key never walk the player toward the target; only a left press on it does, and the queue as it takes the target up.

With Attack on, the server swings at the target alone, at the swing rhythm, while it stands in reach (0.85 m center to center for a Ghost) inside 120° of where the player faces, and every swing it makes arrives as a `blow`. A held facing turns the player to the target however it was chosen, so a right press and the 1 key land swings too. With the facing freed, the player faces the cursor, which stays put while the camera follows, so the swing arc can miss. Watch `vitals(id)` fall and the target's `condition` in `entities()`. Mend and Raise have a recipe of their own below.

Ghosts hit hard: a dreamer standing among two or three falls in well under a minute. Plan the reset into the case: close the session, wait for the checkpoint, and restore position with the relocation recipe and health with a `health_current` update to `energy().healthMax` in the role recipe's heredoc.

Slot 1 stays on when the target changes to another it can act on, and goes off at any other target, at no target, at the target driven off or out of view, at the Moonstone put away while it mends, at a fall, and in a new space. A dreamer it mends who falls keeps it on, since Mend raises them.

**Use an ability.** The belt's slots after slot 1 hold the abilities the player's ranks teach, in the order of their teachings, so a Fighter with the whole kit has Cleave on 2, Challenge on 3, Brace on 4, Lunge on 5, and Rally on 6. To give a character the kit, follow "Give a character a role, ranks, or pools" below, with these statements in its heredoc in place of the Healer and fallen-dreamer ones. Every Fighter ability needs the main hand empty or holding a weapon, as Attack does.

```sql
UPDATE characters SET role='fighter' WHERE name='<fighter>';
INSERT INTO character_ranks (character_id, teaching_id, rank, practice)
  SELECT id, t, r, 0 FROM characters, (VALUES ('strike', 2), ('guard', 1), ('balance-recovery', 1), ('cleave', 1), ('challenge', 1), ('brace', 1), ('lunge', 1), ('rally', 1)) AS v(t, r) WHERE name='<fighter>'
  ON CONFLICT (character_id, teaching_id) DO UPDATE SET rank = EXCLUDED.rank;
```

Use one with a `Digit2`–`Digit6` keydown on `window`, under the same conditions as `Digit1`, or a click on its slot: a `.hud-slot--ability` button on a mouse's belt, named by its localized `aria-label` (a fresh `snapshot -i` finds it), or a `.hud-orb--ability` on the thumb's arc on a phone layout. A slot is a disabled button while its ability is not `usable` or `cooldownSeconds` is above 0, so a click on it then does nothing. The client sends `useAbility` only when the rule allows it. After one, it sends no other until the server's `cooldowns` answer arrives, or for 1 s, so two keydowns in one `eval` send one use. Wait about a second between uses. Each use plays the ability's clip on the user, which only a screenshot shows.

```bash
agent-browser eval --stdin <<'JS'
(async () => {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  const self = window.somnio.entities().find((e) => e.kind === 'player').id
  const before = window.somnio.abilities()
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Digit4', key: '4' }))   // Brace, in the whole kit's order
  await sleep(300)
  return { before, after: window.somnio.abilities(), effects: window.somnio.effects(self), runHeld: document.querySelector('.hud-run--held') !== null }
})()
JS
```

Brace (`braced` in `effects(self)`, about 4 s at rank 1) halves the harm the player takes and holds them to a jog: with Run on, `running()` stays `true` while `player().gait` reads `'jog'` on a walk, and the Run slot carries `.hud-run--held`. Rally gives Balance back to every standing dreamer within 12 m, the player included, so drain some first and watch `energy().balanceCurrent`. Cleave swings at every nightmare within touch that the swing arc meets, each swing a `blow`. The arc follows facing, so target one among them first with the facing held, as for slot 1. Challenge puts `challenged` on every nightmare within 5 m beyond contact, and they turn on the player; target one to read it in `effects(id)`. Lunge needs a targeted nightmare within 6 m beyond contact and no wall between the player and where the leap would land. Across a wall, the slot is grayed out, and its tip's `.hud-tip__warning` reads "A wall is in the way." The leap starts only once the server's `ability` frame for the player arrives, a round trip after the press. While it carries the player, `walk()` reads `{ kind: 'leap', end }`.

The frames show the same effects as a row (`.hud-effects`): a glyph per effect with its whole seconds left, and an `aria-label` such as "Braced, 4 s left". Effects and cooldowns go through a door, so `abilities()` and `effects(self)` read on in the next space.

**The HUD's tip.** HUD parts carry no `title`. A mouse resting on one shows the HUD's own tip at once: one `[role="tooltip"]` element in `.hud` (`.hud-tip`), hidden by the `hidden` class while nothing is under the pointer. `agent-browser hover @eN` on a slot from `snapshot -i`, or `mouse move` to its center, shows it, and the part's `aria-describedby` names the tip's id while it shows. A synthetic `pointerover` works too, with `pointerType: 'mouse'` and `buttons: 0`, since a held button or a touch shows nothing. Read it part by part:

```bash
agent-browser eval --stdin <<'JS'
(() => {
  const tip = document.querySelector('.hud [role="tooltip"]')
  if (tip.classList.contains('hidden')) return null
  return [...tip.querySelectorAll('.hud-tip__title, .hud-tip__aside, .hud-tip__fact, .hud-tip__line, .hud-tip__warning')].map((node) => [node.className, node.textContent])
})()
JS
```

An ability's tip reads its name, its key, its cost (`.hud-tip__fact--spirit` or `--balance`), its channel or "Instant", and its cooldown, both at the rank held and with the set worn (Lunge's a third shorter in the Fighters' six pieces). Then come whom it lands on, the teaching's line, and in `.hud-tip__warning` why a grayed slot waits ("Not enough Spirit", "Needs the Moonstone in your off hand", "Target a nightmare in range") or "Ready in 4 s" while its own cooldown runs. An effect glyph's tip reads its name, its seconds left, and what it does. Moving the mouse off the part, or a press, hides it. On a phone layout the tip shows after a 400 ms hold, and the click after that hold does nothing. Drive it with `pointerdown`, a wait, and `pointerup` with `pointerType: 'touch'`, then a click whose `detail` is 1.

**The Healer's and the Mystic's kits.** A Healer with the whole kit has Deep Mend on 2, Renewal on 3, Radiance on 4, and Calm on 5, and every one needs the Moonstone in the off hand. A Mystic's has Ward on 2, Weaken on 3, Bind on 4, Dream-Bolt on 5, and Veil on 6, and every one needs a focus (a wand or a skull staff) in the off hand. Give either kit with the role recipe's heredoc, keeping its Moonstone statements for a Healer and putting `'wand'` in place of `'moonstone'` in them for a Mystic:

```sql
UPDATE characters SET role='healer' WHERE name='<healer>';
INSERT INTO character_ranks (character_id, teaching_id, rank, practice)
  SELECT id, t, r, 0 FROM characters, (VALUES ('touch', 2), ('depth', 1), ('drawing-back', 1), ('deep-mend', 1), ('renewal', 1), ('radiance', 1), ('calm', 1)) AS v(t, r) WHERE name='<healer>'
  ON CONFLICT (character_id, teaching_id) DO UPDATE SET rank = EXCLUDED.rank;
UPDATE characters SET role='mystic' WHERE name='<mystic>';
INSERT INTO character_ranks (character_id, teaching_id, rank, practice)
  SELECT id, t, r, 0 FROM characters, (VALUES ('ward', 1), ('weaken', 1), ('bind', 1), ('dream-bolt', 1), ('veil', 1), ('sense-the-fallen', 1)) AS v(t, r) WHERE name='<mystic>'
  ON CONFLICT (character_id, teaching_id) DO UPDATE SET rank = EXCLUDED.rank;
```

Deep Mend, Renewal, and Ward land on the targeted dreamer within reach (5 m beyond contact, 6 m for Ward), or on the player with a nightmare or nothing targeted; at a fallen dreamer, or one too far off, the slot is grayed out. Radiance heals and Veil hides every standing dreamer within 5 m, the player included. Weaken, Bind, and Dream-Bolt need a targeted nightmare in reach (6 m beyond contact, 8 m for Dream-Bolt). Read their effects with `effects(id)`: `renewing`, `calmed`, `warded`, `veiled` on dreamers, `weakened` and `bound` on the targeted nightmare. A bound nightmare stays put in `entities()` but still strikes whoever stands in its reach. A Dream-Bolt sends no `blow`, so watch `vitals(id)` fall. A Ward takes the harm of the next blows in the player's place, up to 12 harm at rank 1, so a warded player's `energy().healthCurrent` holds until it is spent and `warded` leaves `effects(self)`; the blow that spends it lands only what the ward could not take.

Deep Mend is a channel of 1.5 s at rank 1. `channel(self)` reads `{ abilityId: 'deep-mend', seconds }` while it runs, and a thin bar drains under the player's frame (`.hud-unit--self .hud-timed`, `aria-label` "Channeling Deep Mend"), and under the target frame when the target channels. The walk under way, a held press's steer included, waits with the player standing and goes on once `channel(self)` reads `undefined` again (or after 1 s with no answer); `walk()` keeps reading it meanwhile. A new press on the ground ends it, and the step it makes breaks the channel; a turn of the cursor does not. Slot 1 stays on through the channel and holds its mends until it lands:

```bash
agent-browser eval --stdin <<'JS'
(async () => {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  const self = window.somnio.player()
  const target = window.somnio.target()   // a dreamer in reach, or none for the Healer themselves
  const before = target === undefined ? window.somnio.energy().healthCurrent : window.somnio.vitals(target)
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Digit2', key: '2' }))
  await sleep(400)
  const during = window.somnio.channel(window.somnio.entities().find((e) => e.name === self.name).id)
  await sleep(1600)
  const after = target === undefined ? window.somnio.energy().healthCurrent : window.somnio.vitals(target)
  const moved = Math.hypot(window.somnio.player().x - self.x, window.somnio.player().z - self.z)
  return { during, before, after, moved }
})()
JS
```

`during` must read the channel and `moved` stay 0; `after` above `before` shows it landed, given someone short of health. To see it break, tap the ground during the channel: `channel(self)` reads `undefined` at once and nothing is healed.

**Sense the Fallen.** A Mystic holding `sense-the-fallen` reads every other fallen dreamer in the space in `sensed()`, however far off, from the moment they log in. For each one lying off screen, a marker sits at the screen's edge toward them (`.hud-sensed__marker`, inside `.hud-sensed`), with their name and an `aria-label` such as "Mira lies fallen to the north-east". A fallen dreamer on screen gets no marker. Stage it with the role recipe: lay a bot's dreamer down fallen and relocate them out of view, such as the North Meadow at `(20, -15)` while the Mystic stands in Edaria Square, then log both in. A raise or a wake of that dreamer empties `sensed()`.

**Trigger NPC dialog.** Dialog arrives as a `serverSay` frame — there is no dialog-specific verb — so it lands in the chat scrollback. Walk within 2 m of the NPC and it greets the player with its greeting, unasked: once per approach, and not again within 30 s. A press on it as above opens its panel when it has one (`window.somnio.servicePanel()`). The press also brings the steps of its dialog that fit the player, by role or by where a quest stands for them, each its reading time after the last. The press that walks the player up brings the first step about 1 s after the greeting, which comes first even when the press reaches the NPC before the greeting would have. Pressing it again brings the next step at once, though at least 1 s after the last line. An NPC with no step that fits the player says nothing past its greeting. While it talks to one bot, its greeting to another that walks up waits for that conversation to end.

```bash
agent-browser eval 'window.somnio.entities().filter((e) => e.kind === "npc")'
# tap the ground beside the NPC (the Walk recipe) until the player is within 2 m, then:
agent-browser wait --fn 'window.somnio.chatHistory().length > 0'
agent-browser eval 'window.somnio.chatHistory().at(-1)'
```

**Quests: Libus's errand.** A carrier with a quest for the player shows a mark over its head: a gold ? while one of theirs is ready to turn in there, else a gold ! while it offers one they may take on, else a gray ? while one of theirs not finished yet is turned in there. `questMarkers()` lists those in view, and `quests()` the log. A new character opens their eyes in the Library at `(2.7, 4.4)`, with Libus at `(5.3, 4.98)` showing `'offer'`. Press him (`screenPoint`), which walks the player up beside him: his panel opens (`servicePanel()` reads `'npc:EdariaLibrary/libus'`) with a row `[data-quest="newcomer-errand"]` and its "Take the quest" button. Click it with a real gesture (a fresh `snapshot -i` finds it). `quests().active` gains `{ questId: 'newcomer-errand', progress: [0, 0, 0, 0, 0] }`, his mark turns to `'inProgress'`, and the Quest log (L, or the Quest log button in `.hud-menu`) lists it with "Visit Mercus in his shop.", "Read the bounty board on the square.", "Meet Pugnax and Sana in their halls.", and "Find the Mystics' tower on the square." The quest tracker under the clock (`.hud-tracker`, `questTracker()`) lists it too, as "Visit Mercus in his shop: 0/1", though it hides on a 1280-wide window while a carrier's panel is open, having no room beside it there.

1. **Mercus.** Leave the Library by its door. The player arrives on the square below the town hall's doorway at about `(35.9, 6.7)`. The shop's door faces south from the house at the square's north edge, its doorway at about `(28.3, 4.3)`; tap just inside it. In `EdariaShop` Mercus stands at `(2.56, 1.96)`. A press on him counts the visit once the player stands within 2 m, whatever is bought: `progress` reads `[1, 0, 0, 0, 0]`, and a line under the target frame (`.hud-quest-line`) says "Visit Mercus in his shop: 1/1" for 3.2 s.
2. **The board.** The notice board stands on the square at `(18.15, 18.1)`, near the well. `fixtures()` lists it as `fixture:EdariaSquare/fixture-1` with its `screen` point. A press there from anywhere on screen walks the player into 2 m of its center and opens its panel ("Bounty board"); from within 2 m it opens at once. `walk()` reads the path meanwhile, and `servicePanel()` the board's id once it opens. A press on the board's model is picked before the ground, but after a body standing in front of it.
3. **The masters and the tower.** A press on Pugnax in the Fighter Hall and on Sana in the Healer Hall counts each visit, both under the one line "Meet Pugnax and Sana in their halls: 2/2". Standing within 3 m of `(12.6, 31.43)` in `EdariaSquare`, the tower's door, counts the tower. The chat then says "Quest done: A Newcomer's Errand. Return to Libus.", and a banner under the target frame (`.hud-quest-banner`) says "A Newcomer's Errand complete" over "Return to Libus." for 4.5 s.
4. **Turn in.** Back at Libus, whose mark reads `'turnIn'`, his panel shows "Turn in" (`aria-label` "Turn in A Newcomer's Errand"). It pays 15 coins (`inventory().coins`), `quests().done` gains `'newcomer-errand'`, and his panel closes, since he then has nothing more for the player (`servicePanel()` reads `undefined`).

A panel closes on walking out of speaking distance, and the Quest log's Give up (`aria-label` "Give up <title>", or "Give up <title>. <what it asks>" for a bounty) drops a quest from anywhere, with what was done toward it. A player holds at most 10, and every offer is grayed out at 10. The Quest log's Share quest (`aria-label` "Share <title> with dreamers near you") offers a quest held, any but a trial or a bounty the day's board no longer offers, to every standing dreamer within 12 m. Each sees `.quest-offer-prompt` ("<name> shares a quest") for 30 s, with "Not now" and "Take the quest", and the sharer's chat says how many it reached and how each answered.

**Take and turn in a bounty.** The board's panel opens with when it turns ("Three new bounties go up every day at 00:00 UTC, in <time>. ..."), then lists the day's three bounties, in lands with nightmares (the crypt among them, not the burial chamber), each a row `[data-quest="bounty:<day>:<land>:<kind>:<objective>"]` titled "Bounty: <place>", with what it asks, what it pays, and "Take the quest" (`aria-label` "Take Bounty: <place>. <what it asks>"). `quests().bounties` holds the same offers. A taken one joins `quests().active` with its `definition`, reads "Taken" on the board, and carries Give up (`aria-label` "Give up Bounty: <place>. <what it asks>"). A `driveOff` bounty counts only nightmares driven off in its land, as the shared credit counts: by every dreamer in the space who fought it, standing or fallen, and every standing dreamer within the share radius. A `collect` bounty counts the trophies the player picks up (see Memor's chain). Done, the chat says "Bounty done. Return to the bounty board.", the board's mark reads `'turnIn'`, and its row's "Turn in" pays its coins. One whose reward says "a magic item" also puts an uncommon item at the land's highest tier into the bag. With the bag full, the Turn in of a bounty that pays an uncommon item is grayed out beside "Your bag is full. Make room in it before you turn this in." The board shows `'offer'` while the player may take a bounty of the day (`mayTakeBounty`: neither held nor turned in, room in the log, and fewer than three of the day taken), and else `'inProgress'` while a bounty taken is not finished yet.

The board turns at 00:00 UTC on the server host's wall clock, which `SOMNIO_DEV_WORLD_HOUR` (the time recipe below) does not move. As it turns, every `quests()` reads the new day's `bounties`, every bounty held or turned in on the day before is gone from `active` and `done`, and the chat says "Your bounty ran out as the board turned." The Quest log and the tracker count a bounty held down ("Runs out in 5 h").

The board is rolled from the UTC day and the fixtures alone, so check it before planning a run that needs one bounty, such as a Wolf's, a Boar's, or a Bogey's trophy, which drops only for a dreamer holding an unfinished `collect` bounty of its kind. Run a `.ts` script with node: read every fixture with `readSectorFile(text, <file name without .somnio-sector>)`, since the roll hashes each land's name, and print `dayBounties(boardDay(Date.now()), bountyLands(sectors))`, all imported from `packages/core/src/index.ts` by its path. `boardDay(Date.now()) + 1` gives the next day's board.

To test a bounty held from an earlier roll of the day's board, as after a deploy that changed the spawns, reroll the board under a scratch copy of the fixtures. Copy `packages/core/fixtures/sectors` to the session scratchpad and change one land's monster spawn to a kind that land lacks. Pick the change with the script above, so it drops exactly one of the day's bounties and leaves the others to take. Then take that bounty on a server running the committed fixtures, and restart the server on the same database with `SOMNIO_SECTORS_DIR` at the copy. Or seed the held bounty's `character_quests` row directly, as Memor's chain below seeds a quest. A bounty's row has its id, `bounty:<day>:<land>:<kind>:<objective>`, as `quest_id`, and also needs `definition`, its JSON as `dayBounties` gives it (`{"day","land","monsterKind","objective","count","reward":{"coins"}}`, `gear` in `reward` when it pays an item). A row whose `definition` is missing or names another id is unreadable and refuses the join.

A share to a recipient who holds and has turned in three bounties of the day between them opens no prompt: the sharer is answered `cannotYet`. So the prompt's Take, grayed with the three-bounties line, shows only when the recipient reaches three while the prompt is open, as by taking a bounty at the board then.

**Stage the quest line, a banner, or a shared quest.** The line under the target frame shows only when a quest count moves, a banner only when a quest is taken on, done, or turned in, and the "<name> shares a quest" prompt only when another dreamer shares one, so a layout check would otherwise need a quest step or a second player for each look. Capture the shell as "Frame time" below does, then call into it with a committed quest's id (`'newcomer-errand'`) or a held bounty with its `definition`: an unknown id throws in a banner and shows no prompt. `shell.hud.questFeedback.showCount({ text: 'Visit Mercus in his shop:', count: '1/1' }, performance.now())` says a line. `shell.hud.showQuestNews({ kind: 'accepted', held: { questId, progress } })`, `{ kind: 'done', held }`, or `{ kind: 'turnedIn', held, study, coins, items }` says a banner. `shell.session.receiveQuestOffer({ offerId, fromName, questId })` shows the prompt, which "Not now" or `shell.session.answerQuestOffer(offerId, false)` takes away. Each shows as a real one does, for its usual time, so read its rects within that time. Through `wait --fn`, memoize the calls on `window`, since a second banner waits its turn behind the first.

**Watch the splash.** Before login the world behind the pre-login screens plays the splash reel: ten shots of 6–8 s joined by a half-second dip to dark, then from the first again. A dip into another space stays dark until the world there has settled, for at most 3 s, and so does the held first shot under reduced motion. So does a cut in the same space that places a dreamer whose pieces are still loading or being dressed. The reel's dreamers are of all four peoples, each in a fixed outfit. It needs no server. It stops when a session attaches, and its last frame stays until the player's body is placed. Poll `window.somnio.splashShot()` to see which shot is up and wait for the next, and screenshot each: `agent-browser screenshot` captures the reel, the 50% veil over it, and the wordmark. Under `prefers-reduced-motion: reduce` it holds the first shot, `town`. Emulate that with `agent-browser set media light reduced-motion` and confirm with `matchMedia('(prefers-reduced-motion: reduce)').matches`. The client reads it once at startup, so set it before opening the page or reload after.

**Screenshot.** `agent-browser screenshot --full <path>` captures the WebGL world and the DOM panels over it in one image. A capture is at 1x device scale unless the viewport says otherwise. Judge fine detail, such as where two outlines join, at 2x: `agent-browser set viewport <width> <height> 2`. Set it before opening the page. On an open page, change the size along with the scale, or reload. The client follows a real zoom or a move to another display, but a `set viewport` that changes only the scale fires nothing the client watches: `#somnio-root` keeps its size, and the ratio's media query does not fire, so the world stays drawn at the old scale. Confirm with `document.querySelector('canvas').width`, which reads twice the canvas's `clientWidth` at 2x; `window.devicePixelRatio` reads `2` even while the world is still drawn at 1x. Enlarged, a 1x capture shows lines as joined that are visibly broken on a 2x display.

A screenshot arrives too late for a combat effect under a second long, such as a swing arc, a Cleave sweep, sparks, or a Lunge trail. Capture those from page code, in the same `eval` that makes the press or keydown, so the frames start with the effect. A `requestAnimationFrame` callback that registers itself again copies the canvas each frame for a second or two by `drawImage` onto a fresh 2D canvas, because the WebGL buffer is readable only in the frame that drew it. Encode with `toDataURL()` only once the capture ends, since encoding each frame slows the frames being captured. Slot 1's first swing comes at the server's swing rhythm, a round trip after the keydown, so give it the longer window. Store the frames on `window`, read them back a few per `eval`, and decode each data URL to a PNG.

**Check a layout across window widths.** A `set viewport <width> <height>` on an open page resizes it and the client lays out again, so one session can judge a panel at several widths without reloading. happy-dom does no layout, so measure a width rule here: compare rects in pixels rather than judging from a screenshot alone. The HUD's parts are:

- `.hud-unit--self`, the player's own frame, top left
- `.hud-unit--target`, the target frame, top center
- `.hud-clock`, the time and the place name, top right
- `.hud-belt`, bottom center: the `.hud-globe--health` and `.hud-globe--spirit` globes, `.hud-belt__panel` with the Balance arc, the `.hud-slots`, and the study line, and the `.hud-menu` of Players, Character, Quest log, and Settings right of the Spirit globe
- `.hud-chat`, the chat, bottom left
- `.hud-tracker`, the quest tracker under the clock, with its heading `button.hud-tracker__head` ("Hide quests" or "Show quests (N)", the count held `.hud-tracker__held`, "4/10"), a `.hud-tracker__quest[data-quest="<questId>"]` per quest it lists, at most three, `button.hud-tracker__more` ("+N more", opening the Quest log) past those, and on a phone layout its `button.hud-tracker__fold` ("+N more" or "Tap to fold"); hidden with no quest held
- `.hud-quest-line` and `.hud-quest-banner`, under the target frame, each hidden while it says nothing
- `.hud-window--players`, `.hud-window--character`, and `.hud-window--quests`, the windows, each with its title alone in `.hud-window__head` and its ✕ (`button.hud-window__close`, "Close Players", "Close Character", "Close Quest log") on the panel's top-right corner. The Quest log's title carries its count (`.hud-window__count`, "4/10"), and it holds a `.hud-quest[data-quest="<questId>"]` per quest held, with its objective lines and, in `.hud-quest__actions`, a Share quest button (but on a trial or a bounty the day's board no longer offers) and a Give up button. The Character window has tabs (`[role="tab"][data-tab="items|stats"]`, on a finger `gear|items|stats`). Its doll `.hud-doll` holds the body `.hud-body` and a place per slot (`[data-slot="<slot>"]`, an empty one naming the slot), the purse `.hud-purse`, and the bag `.hud-bag`, a place per bag place (`[data-place="<0-23>"]`). An item is a `button.hud-item[data-item="<id>"]` in its place. `.hud-stats` holds the Stats tab's groups, a `.hud-stat[data-stat="<key>"]` per line
- `.hud-item-card`, an item's card, opened by a finger's tap or Enter on an item; `.hud-notice`, a refused drag's line; `.hud-ghost`, the item a drag carries

A hidden part's rect reads zero: open a window from the menu first, and give the player a target for the target frame. A surface shown in one game state only needs that state before the loop: the fallen notice, which takes the target frame's place, needs a fallen player, which the "Give a character a role, ranks, or pools" recipe below sets up.

```bash
for w in 1280 760 700; do
  agent-browser set viewport $w 700
  agent-browser eval --stdin <<'JS'
(() => {
  const rect = (selector) => document.querySelector(selector).getBoundingClientRect()
  const box = rect('.fallen-notice')
  const self = rect('.hud-unit--self')
  const clock = rect('.hud-clock')
  return { width: innerWidth, boxWidth: box.width, gapLeft: box.left - self.right, gapRight: clock.left - box.right }
})()
JS
done
agent-browser set viewport 1280 720   # the other recipes assume a wide window
```

A negative gap is an overlap.

**Zoom.** Use real wheel input over the bare play field. The client ignores a wheel event while the pointer is over a panel, so a `WheelEvent` dispatched from `eval` after the pointer last rested on a panel zooms nothing. A negative delta zooms in, toward `zoomFactor()` 1.4:

```bash
agent-browser mouse move 700 450   # a point on the canvas, clear of the panels
agent-browser mouse wheel -200
agent-browser eval 'window.somnio.zoomFactor()'
```

A pinch is two pointers down on the canvas, the second with another `pointerId` and `isPrimary: false`, then `pointermove`s with `buttons: 1` that spread them (zoom in) or close them (zoom out), then a `pointerup` for each. The pinch zooms by the ratio of the pointers' spans and walks nowhere until both are up.

**Phone layout.** The client reads `(pointer: coarse)` once at startup, so launch the session with a coarse primary pointer, then size it as a phone on its side. `--args` replaces the `args` the agent-browser config sets (`~/.agent-browser/config.json`, `--mute-audio`), so name `--mute-audio` again, or the game's sound plays aloud. `--args` splits on commas, so join the two settings with one. Pass the same `--args` on every call to the session: a call without them carries the config's `args`, and a different value relaunches the browser without the coarse pointer.

```bash
agent-browser --session phone --args "--blink-settings=primaryPointerType=2,--mute-audio" open 'http://localhost:17669/'
agent-browser --session phone --args "--blink-settings=primaryPointerType=2,--mute-audio" set viewport 844 390
agent-browser --session phone --args "--blink-settings=primaryPointerType=2,--mute-audio" eval 'matchMedia("(pointer: coarse)").matches'   # expect true
```

There one strip runs along the top (`.hud-strip`): the own frame with small Health and Spirit bars, the target frame, the clock, and ≡ (`.hud-sheet-toggle`), which opens a sheet (`.hud-sheet`) with Players, Character, Settings, and the study line. Slot 1 is the big orb under the right thumb (`.hud-orb--act`), with slots 2–6 on an arc round it (`.hud-orb--ability` for an ability learned, `.hud-orb--empty` after them) and Run at the arc's end, with the gaze lock (`.hud-orb--lock`) beyond it. Above the lock stands the next-target orb (`.hud-orb--next-target`, Tab with no aim), and above Run the pickup orb (`.hud-orb--pickup`, G). Balance is a thin bar at the bottom center. The chat is an icon bottom left (`.hud-chat-toggle`) with its newest lines peeking above it (`.hud-chat-peek`), and opens as a panel. The chat, the sheet, and the windows start closed, and one window opens at a time, down the right edge, covering the clock and the thumb while open. Bodies pick from at least 0.6 m round them. While the facing is held the player faces their target as on a mouse (a dreamer or an NPC only while standing), and with no target the way they walk. Freed, they face the way they walk too, since a finger has no cursor. The lock orb frees and holds the facing, and is always enabled. Shift has no counterpart there, so nothing queues. `set viewport 390 844` shows the "Turn your phone sideways." card over everything, and turning back to 844 by 390 takes it away with the game as it was. The browser here has no touch input of its own (`navigator.maxTouchPoints` reads `0`), so drive it with the pointer events of the recipes above. Touch on a real phone is not covered here; see **Check on a real phone**.

**Check on a real phone.** Use this for a bug the owner saw in a phone's browser that the headless browser and the iOS simulator do not show, and for a change to how the client follows the viewport or a turn. The simulator has only Safari, while iOS Chrome and every other iOS browser but Safari run on WKWebView, which behaves differently: on a turn it fires `resize` while `#somnio-root` still has its old height (WebKit bug 170595). Start Vite as in Step 2, adding `--host 0.0.0.0` (with the sandbox off), and have the owner open `http://<this Mac's LAN address>:<port>/` in the browser where they saw the bug. Safari on the same phone can show nothing wrong. To measure what the phone sees, add a temporary on-screen probe that draws `innerWidth`/`innerHeight` against `#somnio-root`'s `clientWidth`/`clientHeight` at each `resize` and `orientationchange`, and have the owner send a screenshot of it. Remove the probe and confirm the tree is back to its state before it, and stop the server once the owner is done.

**German UI.** Open a session with the browser's accepted language set; `--lang` alone is ignored. `--args` applies only when the session's browser launches, splits on commas, and replaces the config's `--mute-audio`, so name that again. Pass it on every call, as for the phone layout. `agent-browser --session de --args "--accept-lang=de-DE,--mute-audio" open 'http://localhost:17669/'`, then confirm `agent-browser --session de --args "--accept-lang=de-DE,--mute-audio" eval 'navigator.languages'` reads `["de-DE"]`.

**Two players in view of each other.** Separate `agent-browser` sessions get separate `localStorage`, so each holds its own session token.

```bash
agent-browser --session a open 'http://localhost:17669/'
agent-browser --session b open 'http://localhost:17669/'
# log each in as a different account, then from a:
agent-browser --session a eval 'window.somnio.entities().filter((e) => e.kind === "peer")'
```

A client holds the entities in its own sector and the sectors touching it, so two players see each other in the same or in adjacent outdoor sectors and lose each other two sectors apart. Use this for anything needing an independent observer — that a peer's position matches what the walker believes, or that a peer walking out of view is removed. A peer's position arrives in a batched `moves` frame about ten times a second and is drawn interpolated, so compare with a tolerance.

The client's own position is predicted, not authoritative. The server sends a `correction` for self when it rejects a move and when the player falls. An unmodified client has a move rejected only when its reports are held back for longer than the movement allowance covers (two seconds' worth at a little over running speed) and then arrive together.

**Two tabs of one browser.** The tabs of one `agent-browser` session share one `localStorage`, so a case about one tab's stored session token meeting another's, such as Leave Game or a resume, is staged there. With the first tab in the world on a stored token (logged in with "Remember password", or resumed), open `agent-browser --session <name> tab new 'http://localhost:17669/'`, then switch with `tab t1` and `tab t2` (the ids `tab list` prints). The new tab's page load resumes with the first tab's token while the first tab still plays that account. It ends after the three retries on the login card with "Du bist bereits angemeldet." / "Already logged in.", and the stored token stays as it was. Logging another account in there with "Remember password" replaces the stored token with that account's, which `storage local` reads from either tab.

**Log Out Other Browsers.** The game menu offers it while the player is in the world on a connection that holds a session token ("Remember password", or a resume). Without a token, it offers it only while another browser remembers the account. To see it there, log the account in with "Remember password" in a second session and close that session with `agent-browser --session <name> close`, not Leave Game, which revokes its token. Wait for the server to drop it as Step 4 describes, then log in the session under test without "Remember password". The entry opens a dialog of its own (`window.somnio.overlay()` reads `'logOutOtherBrowsers'`) with "Log Them Out" and "Cancel". Confirming closes it, and `chatHistory()` ends with the count ("Einen anderen Browser abgemeldet." / "Logged out one other browser."). With none left it says "Jeder andere Browser ist abgemeldet." / "Every other browser is logged out." On a connection that holds a token, confirming also replaces `somnio.sessionToken` in `localStorage` with a fresh one, while the store still holds this connection's token rather than one another tab has since stored, which `agent-browser storage local` in that session shows, and the old token then redeems `badCredentials`.

**More players without more browsers.** When a case needs several bodies on screen at once (crowded plaques or bubbles), run each extra player as a small Node script beside one browser session. Node 24 has a global `WebSocket`. Register the accounts over the wire first (Step 3), then per player:

```js
const [name, dx, dz, line] = process.argv.slice(2)
const ws = new WebSocket('ws://127.0.0.1:17662/ws')
const send = (tag, payload) => ws.send(JSON.stringify({ tag, payload }))
// Every `move` names the placement revision its last `enterSpace` or `placed` gave: a bot that never sits keeps
// its join's revision only until another dreamer swaps or pushes it, which `placed` says.
let selfId, placementRevision = 0
ws.onmessage = ({ data }) => {
  const { tag, payload } = JSON.parse(data)
  // Each bot's account was registered as `<name>@example.invalid`.
  if (tag === 'hello') send('login', { email: `${name}@example.invalid`, password: '<password>' })
  // The card: make a character called `name` the first time, then play the first one.
  if (tag === 'characters') {
    const [first] = payload.characters
    if (first === undefined) send('createCharacter', { name, people: 'vigils' })
    else send('selectCharacter', { characterId: first.id })
  }
  if (tag === 'enterSpace') ({ selfId, placementRevision } = payload)
  if (tag === 'placed') ({ placementRevision } = payload)
  if (tag === 'correction') console.log(name, 'step refused, still at', payload.x, payload.z)
  if (tag === 'entity' && payload.id === selfId) {
    // A step under 7.5 m onto open floor stays inside the movement allowance.
    setTimeout(() => send('move', { x: payload.x + Number(dx), z: payload.z + Number(dz), facing: 0, gait: 'walk', placementRevision }), 500)
    if (line) setInterval(() => send('clientSay', { text: line, kind: 'say' }), 4000)
  }
}
```

```bash
node <dir>/bot.mjs <name> 0.7 0.3 'Hallo' & echo $!   # character name, step east, step south, a line to repeat
```

New characters start at the starter spawn in `EdariaLibrary`, so log the browser player in there too. Run the bots inside the command sandbox, which allows the localhost connection; disable it only if they fail with `EPERM`. Sandboxed, `& echo $!` also prints `nice(5) failed: operation not permitted`, which comes from zsh and is harmless: the bot runs. Keep the script in a fixed directory, not under `$TMPDIR`, which names a different directory once a command runs unsandboxed. When done, stop the bots by the PIDs `echo $!` printed, with the sandbox disabled, since a sandboxed command cannot signal a process an earlier command started. Then delete the accounts. Deleting an account removes its characters and sessions: `docker exec somnio-pg psql -U postgres -d somnio -c "DELETE FROM accounts WHERE email IN ('<name>@example.invalid', ...);"`.

For a crowd of hundreds, hold every bot's socket in one Node process rather than one process per bot, and open them in batches that log in before the next batch dials. The server holds at most 128 sockets awaiting login, and 8 per address while `SOMNIO_TRUST_PROXY` is set (the compose topology sets it). It answers past those caps with 503 or 429, and closes a socket not logged in within 30 s. A logged-in socket is closed after 10 minutes on the card without a request there. At most 128 may sit there at once, and 8 per address while `SOMNIO_TRUST_PROXY` is set. A login past either is closed 1013, so have each bot pick its character as soon as `characters` arrives. Register the accounts over the wire one after another first, give their emails a shared prefix, and delete them afterwards with `DELETE FROM accounts WHERE email LIKE '<prefix>%'`. To count or size the frames the browser player receives, wrap the `onmessage` setter on `WebSocket.prototype` from an `eval` before logging in, so the game's socket reports each frame to the wrapper. On the Vite dev server its HMR socket also sends, a ping about every 30 s, so a wrapper of `send` keeps only the socket whose URL path is `/ws`. A remembered session opens its socket at page load, before any `eval` runs, so log in without "Remember password" for this, or install the wrapper with `--init-script` as Step 4 describes.

Bots can fight a nightmare to check a server rule live, such as who shares it when it is driven off. A bot fights through the client's frames: `target {targetId}`, `engage {on}`, and `useAbility {abilityId}`. A swing lands only inside the arc of the facing last reported, so a fighting bot re-sends a `move` to its own position about every 300 ms, with its `placementRevision` and `facing` toward where the nightmare stands now: its `entity` frame, then each `moves` entry for its id, as a heading of `atan2(dx, dz)` in degrees (0 = south, 90 = east). A dreamer with no role falls to a meadow's three Ghosts before driving one off. So once each bot's first login has made its character, stop the bots, wait for the checkpoint, and give them their kits with the SQL of "Use an ability" and "The Healer's and the Mystic's kits" before logging them in again. A Mystic's Bind roots the nightmare for 3 s at rank 1, a second longer per rank, on a 15 s cooldown, so cast it just before the last blows to keep each body's distance at the drive-off where the case puts it. The Mystic has then fought the nightmare and shares it wherever they stand, so test the share radius on a bot that never acts on it. Pick the nightmare from `entity` frames by `name` and distance, since a bot also holds the monsters of touching sectors: a bot in the West Meadow sees the Graveyard's Skeletons. Report each step as a `jog` of at most 1 m, 0.4 s apart. A jog keeps the pace credit level at that rate, where a `walk` spends it and then drains balance, which lets a nightmare's strikes land more often. Read who was paid from each bot's `inventory` frames, comparing `coins` before the nightmare's `condition` turns `fallen` and after.

**Hide the tab.** Every check runs headless unless it truly needs a window. Headless, hold the animation frames: a hidden tab is a page whose `requestAnimationFrame` stops while its socket keeps delivering, so a login can complete there. Dispatching `visibilitychange` alone is no substitute, because the frame loop keeps running and catches up before anything is read. The `visibilitychange` below also starts the hidden tab's walk timer. A page that is not really hidden runs that timer unthrottled, every 0.1 s, so a path walks on smoothly rather than in once-a-second steps.

```bash
agent-browser eval --stdin <<'JS'
window.__realRAF = window.requestAnimationFrame
window.__heldFrames = []
window.requestAnimationFrame = (callback) => { window.__heldFrames.push(callback); return 0 }
Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
document.dispatchEvent(new Event('visibilitychange'))
JS
# act while hidden, then return and let the frames run again:
agent-browser eval --stdin <<'JS'
delete document.visibilityState
document.dispatchEvent(new Event('visibilitychange'))
window.requestAnimationFrame = window.__realRAF
window.__heldFrames.splice(0).forEach((callback) => window.__realRAF(callback))
JS
```

What the frame loop writes to the page, such as the splash dip's opacity, changes only on a frame, so read it inside a `requestAnimationFrame` callback scheduled after the restore, not straight after the return. `splashShot()` is current at once, because the return itself halts a reel whose session has attached.

Hiding forgets every pointer down and ends a steer, so press again after the return. Peers, speech bubbles, and raise rings follow the clock, so on return they show where things stand now.

Combat effects do not catch up. Once the tab has been hidden for 1.5 s, a blow, sweep, wave, or burst still to land is dropped on its return, and an arc, ring, spark, trail, stagger, flash, hit-pause, shake, or lift under way ends, as does a drop's flight, which lies where it lands. A `blow` or `ability` arriving while the tab stays hidden shows nothing, so act again after the return to see one. A Challenge mark or a Brace outline lasts its effect's time, so one that ended while the tab was hidden is gone and one that still runs shows on. A one-shot clip started in the first 1.5 s of a hide may still finish on return, because the clips are the animation mixers', not the combat effects'.

To see what the first frames back draw, install a `visibilitychange` listener before hiding that, on `visible`, records a sample (say a peer's `entities()` position) on each `requestAnimationFrame` for a few hundred milliseconds, and read the samples after the return.

To land a frame at a chosen moment, such as an `ability` frame once the tab has been hidden past 1.5 s, or to stage a slow answer, hold the inbound frames. Wrap the `onmessage` setter on `WebSocket.prototype` before logging in, as "More players without more browsers" describes, so the game's handler runs behind a wrapper that, while a hold is on, queues each message and on a timer hands the queue to the real handler in order. Queue every frame during the hold, not only the one under test, so none overtakes another. A really hidden tab fires its timers at most about once a second, so allow that slack in the release time. Confirm the hide from the game tab itself: have a `visibilitychange` listener there, such as the one above, also record `document.visibilityState` and `performance.now()` on each change, and reading that record after the return shows how long the tab was hidden when the held frame was released.

A race between the player's own `move` reports and a seat or posture change the server made, such as a slide along a bench or a stand-up under way, does not happen on localhost, where every answer arrives before the next report. To reach it, defer every inbound frame by the same 100-300 ms in that wrapper, so their order holds. For an animation check (a blend, a pose change, a flinch), judge continuity by what is drawn: each frame's bone rotation steps and the node's and hips' world steps, against the same clip's own motion at full weight. A clip's weight changing fast is no defect, since a clip taking over rises as fast as the others fall. Stage what live play rarely lines up, such as a flinch on a fading flinch, two postures inside one hit-pause, or a raise during a fall, by calling `showBlow`, `updatePosture`, and `updateCondition` on a staged `scene` (see "Render a staged scene without a server" below, whose "Modules" bullet imports it and whose combat bullet says when to tick before `showBlow`).

For a check that needs a really hidden tab, such as the walk timer's real cadence, open the session `--headed` from its first command. There, a second tab in front fires `visibilitychange` on the game page and stops its `requestAnimationFrame`; switching back makes it visible again. Tab ids are the `t<n>` ids `tab list` prints, and positional integers are refused. An `eval` sent while the blank tab is in front runs in that tab, so switch back before reading `window.somnio`.

```bash
agent-browser --session a --headed open 'http://localhost:17669/'
# log in, then:
agent-browser --session a tab new about:blank   # the game tab is now hidden
agent-browser --session a tab t1                # t1 in a fresh session; otherwise the game's id from `tab list`
```

In a really hidden tab a walk along a path goes on, driven by a timer that wakes about once a second, so for the first five minutes the player keeps up with the clock. Each wake walks at most 2 s (`MOVE_ALLOWANCE_SECONDS`, what the movement allowance holds). After five minutes hidden, Chrome wakes the timer about once a minute, so the walk then covers 2 s a minute.

**Speech bubbles.** Log two players in as above, put them where the case needs, and have the speaker press Enter to open the chat, type `/y <text>` into its field (a fresh `snapshot -i` finds it), and press Enter, which sends the line and closes the chat. Both new characters start inside `EdariaLibrary`, where each draws the other and the bubble hangs over the speaker's head. With several speakers together, each bubble takes the nearest spot round its speaker's head that is clear of heads, other bubbles, and panels, and glides back over the head once that is free. The bubbles are painted on their own canvas (`#somnio-bubbles`) over the world and under the panels. Only a screenshot shows them: `snapshot` finds no element for them, and `window.somnio` has no call that reports them.

To read what the scene computed, such as where each bubble was placed and in which mode, wrap a scene method from an `eval` on the dev server. Inside an async IIFE, `const { WorldScene } = await import('/src/scene/worldScene.ts')` returns the module the page runs, so replacing `WorldScene.prototype.placedBubbles` with a wrapper that stores its result on `window` records every frame's placements. The working tree stays untouched, and a page reload removes the wrapper. A wrapper installed before login also records what the splash reel stages, its figures' bubbles and scripted clips such as a fall, until the session attaches. To keep only what the join does, record only while `window.somnio.connectionState()` reads `'attached'`. `placedBubbles` still returns the reel's last bubbles after that, until the player's body is placed. Restart Vite first when `worldScene.ts` or anything it imports was edited since Vite started: the page then loads the module under a `?t=` URL, the plain import returns a second copy, and the wrapper on it never runs. Without a restart, import the URL the page loaded instead: `performance.getEntriesByType('resource').map((entry) => entry.name).filter((name) => name.includes('/src/scene/worldScene.ts')).at(-1)`.

- **Pinned at the edge.** Put both outdoors, further apart than the screen shows, and within a yell's 80 m. At the default zoom in a 1280×720 window the view reaches about 12 m to either side of the listener and about 10 m of ground up and down the screen, and zoomed fully out about 16 m and 13 m, so 20 m apart is enough in any direction at any zoom. The bubble pins on the line toward the speaker, as near the screen's edge as is clear of heads, other bubbles, and panels. The listener's chat line names a compass direction.
- **Past a room's wall.** Keep the listener in the room and put the speaker outdoors within about 30 m of that room's door. The starter room is 7.68 m square, so at the default zoom all of it and the spot past its wall are on screen wherever the listener stands in it. Where a panel covers that spot the bubble pins at the edge and the chat line names a direction. The chat's lines bottom left count as a panel while they show, and every arriving line, the voice's own included, keeps them shown for another 8 s. Move the listener until the spot lies clear of them. A voice placed by the door names no direction in chat, which tells the two placements apart, and it always arrives crumbled.

Relocate with the recipe below. Its `sectorName()` check cannot confirm a move within the starter room, since a lost race and a self-heal land there too, so check `player()` instead.

A bubble is as tall as its lines and cuts none. To measure how NPC lines wrap, no server, Vite, or install is needed, and the result is the browser's real glyph widths, which no unit test's fixed-width measure gives. A line within the budget wraps to about four.

Read each NPC's greeting and steps with `node` from the sector fixtures, with their German from `packages/core/data/dialog.json`, and put a long name (twelve `M`s, what the line budget counts a `$name` as) in place of `$name`. Then open `about:blank` and, in an `eval`, run `wrapSpeech`'s greedy word wrap (`packages/web/src/scene/speechBubbleText.ts`) with a canvas context's `measureText`, in the bubble's font (`10px system-ui, sans-serif`) at `BUBBLE_TEXT_WIDTH` (140 px). The script below writes the `eval` with the lines in it, and the `eval` returns the five that wrap longest:

```bash
node -e '
const fs = require("fs"), dir = "packages/core/fixtures/sectors";
const dialog = JSON.parse(fs.readFileSync("packages/core/data/dialog.json", "utf8"));
const lines = fs.readdirSync(dir).flatMap((file) => JSON.parse(fs.readFileSync(`${dir}/${file}`, "utf8")).npcs ?? [])
  .flatMap((npc) => [npc.greeting, ...(npc.dialog ?? []).map((step) => step.text)].filter((text) => text !== undefined))
  .flatMap((en) => [en, dialog[en]?.de ?? en]).map((line) => line.replaceAll("$name", "M".repeat(12)));
fs.writeFileSync(process.argv[1], `(() => {
  const context = document.createElement("canvas").getContext("2d");
  context.font = "10px system-ui, sans-serif";
  const wrap = (text) => text.split(" ").reduce((lines, word) => {
    const candidate = lines.length === 0 ? word : lines.at(-1) + " " + word;
    if (lines.length > 0 && context.measureText(candidate).width <= 140) lines[lines.length - 1] = candidate; else lines.push(word);
    return lines;
  }, []);
  return ${JSON.stringify(lines)}.map((line) => [wrap(line).length, line]).sort((a, b) => b[0] - a[0]).slice(0, 5);
})()`);' "$TMPDIR/npc-wrap.js"
agent-browser open about:blank
agent-browser eval --stdin < "$TMPDIR/npc-wrap.js"
```

The wrap breaks only at spaces, which is all an NPC line needs; `wrapSpeech` also breaks a word wider than a line between its graphemes.

**Compare variants of a drawn look.** To let the owner pick among values for a look the client paints, such as a speech bubble's margins or a plaque's padding, render each variant with the real painter rather than a mockup. Put a throwaway page and module beside `packages/web/index.html` that import the painter (for a bubble `paintSpeechBubble` and `speechBubbleFrameSize` from `/src/scene/overlayArt.ts`, and `wrapSpeech` from `/src/scene/speechBubbleText.ts`) and draw sample content on a 2D canvas at a zoom: for a bubble a short line, a long one that wraps, a yell, and a whisper. It needs no gameplay server. Start Vite as Step 2 says. For each variant, set its values in the source and confirm the served module carries them, as Step 2 checks: a field of an object reads `name: value`, and a core value such as the bubble's width is served under `/@fs/`. Restart Vite when the check fails. Then open `http://localhost:<port>/<probe>.html` again and screenshot it. Stack the screenshots into one image, each labeled with its values, and send it to the owner. Before committing, delete the probe files and set the values the owner chose.

**Portraits.** The HUD frames' portraits are drawn on the world canvas, in the circles the frames leave open (`.hud-portrait`, `GameHUD.portraits`), so only a screenshot shows them. To time the pass, wrap `WorldScene.prototype.drawPortraits` as the bubble recipe wraps `placedBubbles`, and repeat the pass inside the wrapper until frames slow. On Apple's ANGLE Metal renderer, `EXT_disjoint_timer_query_webgl2` overstates the pass many times over, so do not time it that way.

**Watch a body turn.** No `window.somnio` reading carries a body's drawn yaw: `entities()` has no facing, and `player().facing` is where the player faces, which the drawn body turns toward over several frames. To judge a turn, such as a swap's facing or a turn under reduced motion, capture the shell as "Frame time" does. Then push `[performance.now(), ...ids.map((id) => shell.scene._yawFor(id))]` onto a `window` array on every `requestAnimationFrame`, the ids taken from `entities()`, memoized on `window` since `wait --fn` runs its expression twice. Read back the rows where a yaw changed. The yaws are radians, and the last row of a turn can jump by 2π, so compare them modulo 2π. A snap is one changed row, and an eased turn spreads over several at about 9° a frame at 60 fps, so judge with a turn well over that. For a reduced-motion check, run a second session at normal motion as its control. Set reduced motion before opening the page, as "Watch the splash" says. With the facing held, the default, a press that targets a body turns the presser toward it first, eased even under reduced motion, so read the rows after that turn.

**Frame time.** Check a change against the frame budget in `packages/web/AGENTS.md` ("Frame budget"). Check the load first (`uptime`): simulators or a build running beside the browser make every part of the frame about 2.5 times slower, so compare only figures taken in one sitting. Read the script's share with `frameStats()` after standing about five seconds in the scene, since its window starts with the page load's frames. For the GPU, `gl.finish()` returns before the GPU does on ANGLE Metal, and `EXT_disjoint_timer_query_webgl2` overstates. Instead, capture the shell once and time bursts of renders, each closed by a one-pixel `readPixels`, which waits for the GPU:

```js
(async () => {
  // After an edit Vite stamps the module with `?t=`, so import the URL the page loaded.
  const url = performance.getEntriesByType('resource').map((e) => e.name).filter((n) => n.includes('/src/ui/appShell.ts')).pop();
  const { AppShell } = await import(url);
  const shell = await new Promise((resolve) => {
    const onFrame = AppShell.prototype.onFrame;
    AppShell.prototype.onFrame = function (ts) {
      AppShell.prototype.onFrame = onFrame;
      resolve(this);
      return onFrame.call(this, ts);
    };
  });
  const { renderer: r, scene: s } = shell;
  const gl = r.getContext();
  const sync = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
  const burst = () => {
    r.render(s.scene, s.camera);
    sync();
    const t = performance.now();
    for (let i = 0; i < 60; i++) r.render(s.scene, s.camera);
    sync();
    return (performance.now() - t) / 60;
  };
  const runs = Array.from({ length: 7 }, burst).sort((a, b) => a - b);
  return runs[3].toFixed(2) + ' ms a frame';
})()
```

The bursts time a frame that captures no sun snapshot, as most frames do. A frame that does capture adds a render of its own before the world's, one shadow pass of half the static casters. To time that, run `s.markStaticShadowsDirty(); s.drawSunSnapshots(r);` before each render of a burst. That times the usual split capture. A whole capture draws every static caster in one pass instead. A reveal takes two such passes. While the sun follows a fast clock, it takes one on each frame its snapshot is stale, as each frame its direction moves, and none while it stands still, as at night.

To weigh a scene change, toggle it between bursts in the same `eval`, A, B, A, B, rather than across reloads. To catch a program compiled at first sight, read `frameStats().programs` before and after walking somewhere new. A rise means something `WorldScene.prewarm` should have compiled.

A new dreamer wears nothing and is drawn in their people's base clothes, about a tenth of the vertices of one wearing a set piece in every armor and jewelry slot. Before timing a cost that grows with a body's vertices, such as skinning, a bounding volume, or a bake, give the dreamer you measure with a role and a tier-3 set piece of that role's line worn in each of those slots, by the role block and the set-piece SQL in "Give a character a role, ranks, or pools" (an `equipped_slot` row per slot, in place of the example's `bag_place`). Timed in base clothes, the cost reads about ten times too low.

Draw calls in play swing by tens between one `frameStats()` window and the next at the same spot, as nightmares wander across the edge of the view or of the sun's shadow volume. A nightmare is drawn as its model's meshes, about ten a pass, where a dressed dreamer is one. To weigh a change to them, rank the options first in a staged scene ("Render a staged scene without a server"), which holds still. Read its count from its own renderer's `renderer.info.render.calls` after each `render`, the shadow passes included, since `frameStats()` reads the page's renderer instead. A staged renderer resets that count at every `render`, so it drops the capture render `drawSunSnapshots` makes before the world's, and with it every static caster's shadow, which the world's render does not draw. To count the capture, set `renderer.info.autoReset = false` and call `renderer.info.reset()` once a frame, as the game's renderer does. It draws the sectors it is given rather than the player's sector and those touching it, and no portraits, so its counts differ from play's. Then take the absolute figures in play, alternating the variants several times at each spot with a fresh `frameStats()` window, about five seconds, for each.

`frameStats()` does not say which call made a slow frame. To find it, wrap the calls under suspicion in the page. Import each module by the URL the page loaded, as the bubble recipe does, and replace the prototype methods in question (such as `GameplayPredictor.prototype.runTick`, `ClientWorld.prototype.follow` and `addSector`, `WorldScene.prototype.addSector` and `removeSector`) with wrappers that push `{label, ms, end}` from `performance.now()` onto a `window` array. In the game's scene a crossing's placements are built and its left sectors disposed inside `WorldScene.prototype.tick`, in `buildInReach` and `workSectors`, not in `addSector` and `removeSector`, so wrap those two to time them. These calls nest, so each time includes the wrapped calls inside it. Wrap `FrameStats.prototype.record` from `/src/ui/frameStats.ts` the same way to log each frame's `parts` with its end time, and assign each call to the first frame that ends after it. A call made between frames, as a message handler's is, lands in the next frame's window although it is outside that frame's script. The page's `performance.now()` steps 0.1 ms, so a call far shorter than that, such as one `buildPlacement`, reads 0: sum its times over the frame, or time the call that loops over it. three's `WebGLRenderer` assigns `render`, `compile`, and many other methods in its constructor, so a wrap on `THREE.WebGLRenderer.prototype.render` never runs; wrap the captured shell's `renderer.render` on the instance, which also logs each portrait render and each sun capture's as an entry of its own.

To see what a slow `world` part spends inside `renderer.render`, wrap methods of `WebGL2RenderingContext.prototype` the same way: the draws (`drawElements`, `drawElementsInstanced`, `drawArrays`, `drawArraysInstanced`), the uploads (`texStorage2D`, `texSubImage2D`, `texImage2D`, `texSubImage3D`, `bufferData`), and the compiles' wait. `compileShader` and `linkProgram` return at once, and three waits for a link in `getProgramParameter` and `getShaderParameter`, so time those. The counts cover the whole frame, the portraits' renders and a sun capture's included. Wrap the captured shell's `renderer.shadowMap.render` for the shadow passes. The world's draws the moving casters, and on a frame that captures, the capture's comes before it. A reload removes every wrapper.

**Throttle and sample.** `agent-browser` has no CPU throttle, so go through CDP from a node script with Node's global `WebSocket`. `agent-browser get cdp-url` gives the browser's socket: find the game page with `Target.getTargets`, attach to it with `Target.attachToTarget` (`flatten: true`), and send `Emulation.setCPUThrottlingRate` with that `sessionId`. Keep the socket open for the whole measurement, since the emulation ends with its session. To see allocation churn rather than what survives, sample with `HeapProfiler.startSampling` and `includeObjectsCollectedByMajorGC` and `includeObjectsCollectedByMinorGC` both true, then read the tree from `profile.head` in what `HeapProfiler.stopSampling` returns. The dev server loads more than the 250 entries a page's resource timing keeps by default, so a module loaded late, such as a worker, is missing from `performance.getEntriesByType('resource')`. Raise the limit with `performance.setResourceTimingBufferSize(5000)` in an init script, installed with `--init-script` as Step 4 describes.

**Relocate the character.** The server holds the gameplay session for a few seconds after the page goes away, because the Vite proxy keeps the upstream WebSocket alive. Both the disconnect checkpoint and the periodic 30 s checkpoint write the character row, so a DB `UPDATE` issued too early is silently overwritten, and an immediate re-login fails with "Du bist bereits angemeldet." / "Already logged in." on the login card. When a re-login still fails that way after the wait, restart Vite: its proxy can keep the old upstream socket open. Order matters, and the post-login `sectorName()` read is the success predicate. The Notes' no-sleep rule is suspended here only because no page exists to poll between close and login:

```bash
agent-browser close; sleep 8   # closes only the default session (--session a/b need their own close)
docker exec somnio-pg psql -U postgres -d somnio -c "UPDATE characters SET space='outdoors', position_x=20, position_z=-15 WHERE name='<character>';"
agent-browser open 'http://localhost:17669/'
# log in and play <character>, then: agent-browser eval 'window.somnio.sectorName()'  — expect 'NorthMeadow'; the old sector
# here means the checkpoint won the race; close and repeat. A position inside geometry or outside
# every sector self-heals to the starter spawn in EdariaLibrary with no error, so pick open ground.
```

`space` and `position_x`/`position_z` hold what `spaceId()` and `player()` report: a space id, and meters in that space's coordinates. `(20, -15)` is open ground in the North Meadow, whose origin is `(5.12, -30.72)`. The North Wood north of it, at origin `(5.12, -61.44)`, holds a nightmare spawn area: a player placed inside it, as at `(20, -46)`, is struck and falls within half a minute. That fall plays from its first frame. To see a body come into view already fallen, close the session once the player lies fallen, wait as above, and log in again: the player's own body is placed lying, at its fall's last frame. An interior's positions run from its own north-west corner.

A character that has never joined has no gameplay session and no checkpoint to race. Write its `space`, `position_x`, and `position_z` before its first Play, and that Play joins it there, with no close and no wait. `space='EdariaShop', position_x=2.56, position_z=3.3` stands in front of Mercus, at `(2.56, 1.96)`, within speaking distance.

To test a nightmare's leash or its walk home after giving up, use the North Wood's Wolves, whose spawn area runs over x 14.4 to 26.56 and z -52.96 to -45.6 in the outdoor space. Its Bogey keeps further north, over x 16.12 to 23.12 and z -60.84 to -57.64. A spawn fills one nightmare at a time, the first at its kind's respawn time or after 60 s, whichever comes first, and one more each respawn time after that. So the North Wood's first Wolf stands 50 s after the server starts and all four only after 200 s.

A Wolf's leash is 14 m. Walking home it runs at 2.8 m/s, so it outruns a jogging dreamer and a running one gains on it only slowly, draining balance. To swing at it on its way, give the Fighter Lunge and leap to it. `EdariaArena` is too small to lead a Ghost reliably past its 12 m leash.

**Give a character a role, ranks, or pools.** Write under the same rule as relocating: close both players' sessions (and stop any bot) and wait for the checkpoint first, or it overwrites the row. Several statements go in one heredoc, and `docker exec` needs `-i` for it: without `-i` the heredoc never reaches psql, which prints nothing and applies nothing. This makes `<healer>` a Healer with `touch` at rank 2 and `drawing-back` at rank 1 (a raise needs Drawing Back, which needs Touch 2) and the Moonstone in the off hand, in place of whatever it held, which slot 1 needs to mend or raise. It also lays `<dreamer>` down fallen (a partial `health_current`, such as 40, gives a mend something to do instead). The upserts and the replaced off hand make the block safe to run again:

```bash
docker exec -i somnio-pg psql -U postgres -d somnio -v ON_ERROR_STOP=1 <<'SQL'
BEGIN;
UPDATE characters SET role='healer' WHERE name='<healer>';
INSERT INTO character_ranks (character_id, teaching_id, rank, practice)
  SELECT id, t, r, 0 FROM characters, (VALUES ('touch', 2), ('drawing-back', 1)) AS v(t, r) WHERE name='<healer>'
  ON CONFLICT (character_id, teaching_id) DO UPDATE SET rank = EXCLUDED.rank;
DELETE FROM items WHERE character_id=(SELECT id FROM characters WHERE name='<healer>') AND equipped_slot='offHand';
INSERT INTO items (id, character_id, base_id, tier, rarity, affixes, equipped_slot)
  SELECT gen_random_uuid(), id, 'moonstone', 1, 'common', '[]', 'offHand' FROM characters WHERE name='<healer>';
UPDATE characters SET health_current=0 WHERE name='<dreamer>';
COMMIT;
SQL
```

After logging in, `window.somnio.lucidity().role` on the healer reads `'healer'` and `window.somnio.energy().healthCurrent` on the dreamer reads `0`. Anything else means a checkpoint won the race, so close and repeat. A raised dreamer stands again, and one who wakes is also moved to the inn, so a retry re-runs the block, plus the relocation recipe after a wake.

The table refuses a `health_current` above the stored `health_max` (`characters_health_check`), and `health_max` grows only once the server has stored the raised maximum. So after granting `toughening` ranks, log the character in once and wait for the checkpoint before writing a `health_current` above the old `health_max`. Under `ON_ERROR_STOP=1` the refused statement rolls the whole block back.

A set piece goes in the same block as an `items` row with `rarity='epic'`, `line` its role, and `tier` 3, the tier of `SET_TIERS`. The table refuses a `line` without `epic` and an `epic` without a `line` (`items_line_epic_check`), and a line at any other tier, or on a base that is not armor or jewelry, fails the join, since the item repository refuses to load it. Each row is worn or carried, not both (`items_worn_or_bagged_check`): give a carried piece its `bag_place` (0 to 23), and a worn one the `equipped_slot` its base is worn in (`cap` in `head`, `shoulders` in `shoulders`, `tunic` in `chest`, ...), since a piece in a slot its base does not fit fails the join too. Delete what holds that place or slot first, as the block does for the off hand, so the block stays safe to run again. This puts a Healer's cap, "Linen Wimple", in the bag's sixth place:

```sql
DELETE FROM items WHERE character_id=(SELECT id FROM characters WHERE name='<healer>') AND bag_place=5;
INSERT INTO items (id, character_id, base_id, tier, rarity, affixes, bag_place, line)
  SELECT gen_random_uuid(), id, 'cap', 3, 'epic', '[]', 5, 'healer' FROM characters WHERE name='<healer>';
```

Sold to Mercus, a set piece shows in his Buy back section with its set.

**Mend and raise.** With Mend on, a Healer mends a standing dreamer within 3 m, center to center, once a second: +10 health for 8 spirit. It waits, still on, while the dreamer is at full health or the Healer is short of spirit. With the player as their own target it mends them. At a fallen dreamer it raises them instead, only within touch (0.85 m) and with Drawing Back held. The raise takes 6 s and 40 spirit, then the dreamer stands and Mend goes on mending them.

Play the Healer in the browser and the dreamer as a bot from "More players without more browsers", run with no step and no line (`node <dir>/bot.mjs <dreamer> 0 0`). Run the bot once so it makes its character, stop it, and run the role block above ("Give a character a role, ranks, or pools") with both sessions closed. Start the bot again and log the Healer in; both stand on the `EdariaLibrary` spawn at (2.7, 4.4). Then step off the dreamer and press them, which targets them and switches slot 1 on from within reach, in one eval:

```bash
agent-browser eval --stdin <<'JS'
(async () => {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  const canvas = document.querySelector('canvas')
  const press = (at) => {
    const init = { clientX: at.x, clientY: at.y, button: 0, buttons: 1, pointerId: 1, isPrimary: true, bubbles: true }
    canvas.dispatchEvent(new PointerEvent('pointerdown', init))
    window.dispatchEvent(new PointerEvent('pointerup', { ...init, buttons: 0 }))
  }
  const dreamer = window.somnio.entities().find((e) => e.kind === 'peer')
  press(window.somnio.groundScreenPoint(dreamer.x + 0.7, dreamer.z))   // within touch, beside the body
  for (let waited = 0; window.somnio.walk() !== undefined && waited < 4000; waited += 100) await sleep(100)
  press(window.somnio.screenPoint(dreamer.id))
  const look = document.querySelector('.hud-slot--act').dataset.look   // 'raise' at a fallen dreamer, else 'mend'
  const self = window.somnio.player()
  const samples = []
  for (let second = 0; second < 7; second += 1) {
    await sleep(1000)
    const condition = window.somnio.entities().find((e) => e.id === dreamer.id)?.condition
    samples.push({ vitals: window.somnio.vitals(dreamer.id), spirit: window.somnio.energy().spiritCurrent, condition })
  }
  return { target: window.somnio.target(), look, engaged: window.somnio.engaged(), away: Math.hypot(self.x - dreamer.x, self.z - dreamer.z), samples }
})()
JS
```

`target` must be the dreamer's id and `engaged` `true`. A mend shows `vitals` rising about 0.1 a second and `spirit` falling 8 a mend until the dreamer is whole. A raise shows `condition` at `fallen` for about 6 s, then a standing band, and needs `away` under 0.85. While it runs, `raise(dreamer.id)` reads the Healer's name and the seconds left, and a gold bar fills under the target frame (`.hud-unit--target .hud-timed`, its fill `.hud-timed__fill--raise`, `aria-label` "Being drawn back by <healer>"); the dreamer's own client shows the same bar under its own frame. To see the reaches hold, stand the Healer about 2 m off instead: a mend still lands there, and a raise never begins.

**Set the time of day.** The server reads world time off its wall clock: a world day to each real hour, midnight on every full UTC hour, so the sun rises at :15 past each hour and sets at :50. No admin verb sets the clock. To stage an hour, restart the dev server with the `/somnio-server` skill's Step 3 command plus `SOMNIO_DEV_WORLD_HOUR`, such as `SOMNIO_DEV_WORLD_HOUR=23` for 23:00. Without `SOMNIO_DEV_DEFAULTS=1` it refuses to boot. The world reads that hour at boot and runs on from there, a world hour every 2.5 minutes of real time. Before a check that needs daylight, or before leaving the client for the user to try, work out the hour now. On a server started with `SOMNIO_DEV_WORLD_HOUR` it is that hour plus one hour for every 2.5 real minutes since the server started, and on one started without it the minutes past the full UTC hour divided by 2.5. The sun sets at 20:00 world time, so when less than about 25 real minutes of day remain, restart with `SOMNIO_DEV_WORLD_HOUR` first, at an hour no later than 10. The client takes the clock from each `enterSpace`, so log in again, or take a door, after the restart. Outdoor light follows the clock. An interior is lit by its `brightness` and its flames, whatever the hour, and only the light through its first door to the outdoors follows the clock (a room with none, such as the burial chamber, has no such light).

**Judge a change to the sun.** Judge it, or one to its shadows or anything else keyed to the world clock, with the sun moving. Stage a daylight hour and measure the symptom twice, once on the code without the change and once with it. Never judge it at whatever hour the clock happens to show: at night the moon stands still, so nothing that depends on the sun's turn shows. Check it in the splash's time-lapse shot too (`window.somnio.splashShot() === 'time-lapse'`), the one place the sun turns far faster than in play. The shot runs from 16:00 to 07:00 in 8 s, so judge it in about its first 2 s, before the sun sets. "Watch the splash" says how to reach it.

**A night-only door.** No committed door carries `nightOnly`. To see one refused, copy `packages/core/fixtures/sectors` to a scratch directory, add `"nightOnly": true` to the outer door of a pair there, and start the server with `SOMNIO_SECTORS_DIR` pointing at the copy and a daytime `SOMNIO_DEV_WORLD_HOUR`. Taking that door, the server answers `doorRefused`, `chatHistory()` ends with "This door opens only at night.", and "Opens at night" shows at the doorway's top for 1.8 s. A tap at the door's `doors()` `screen` asks for it again.

**Tacita's tower.** Tacita, the Mystic master (`npc:EdariaMysticTower/tacita`), stands at `(3.55, 1.45)` in `EdariaMysticTower`. Its door, `to-edariamystictower` on the tower in the north-east corner of Edaria Square's south-west quarter, faces south; tap the ground at its doorway, about `(12.6, 31.5)` in the outdoor space.

Inside, a press on Tacita opens her panel ("Master of the Mystics") for a dreamer with no role. Her dialog follows where the trial stands for the dreamer. While it is offered to them, she asks them to take it and promises to say then where its three hidden places lie. While they hold it, she says where they lie. Each is a 3 m circle round a point, which in the outdoor space are `(-24, 30)` in the West Meadow, `(50, 8)` in the Autumn Wood, and `(12, -14)` in the North Meadow. With the trial taken ("Ask for the trial" in her panel), walking into each one sets that place's count in the `'mystic-trial'` entry of `quests().active` to 1 (`progress` `[1, 0, 0]` after the West Meadow's), and the chat says "You found a hidden place, 1 of 3." for each but the last, which says "Quest done: The Mystics' Trial. Return to Tacita." Her panel then offers "Become a Mystic", which makes the role theirs. A dreamer holding another master's trial is told to finish or give that one up first. To skip the walk, relocate the character beside each circle with the relocation recipe, then tap the ground inside it: the space counts a place only on an accepted `move` there.

**The Graveyard and the crypt.** The Graveyard is the outdoor sector at origin `(-71.68, 0)`, west of the West Meadow, which it touches. Relocate a character to `(-36, 20.4)` in the outdoor space, open ground on the road east of its arched gate, and `sectorName()` reads `'Graveyard'`. Inside the iron fence the church stands in the middle, Skeletons (`name: 'Skeleton'`, the `skeleton-minion` kind) rest and wander among the graves south of it, about x -60 to -42 and z 25 to 29, and Skeleton Warriors on its east side, about x -45 to -40 and z 10 to 17. The crypt's door, `to-graveyardcrypt` on the tomb south-west of the church, faces east; tap the ground at its doorway, about `(-56.8, 20.5)`. `spaceId()` then reads `'GraveyardCrypt'`, and the player stands at `(14.56, 5.12)`, inside its door on the east wall and beyond every nightmare's notice. The door to the burial chamber is across the crypt on its west wall: tap about `(0.3, 5.12)`. The crypt's two spawn areas lie in its middle (Skeletons x 7.7 to 9.9, Skeleton Warriors x 5.4 to 7.6, both z 0.6 to 9.6), so the way west is a fight, and its Skeletons and Skeleton Warriors fell a dreamer crossing toward the west door within seconds. A check that has to cross that door, such as the chamber's music playing on from the crypt, relocates the dreamer at full health to `space='GraveyardCrypt', position_x=1.6, position_z=5.12`, just east of it, and crosses at once. Writing `health_max` itself buys nothing, since the join recomputes it from ranks and gear. To skip the crypt, relocate into the chamber itself, `space='GraveyardBurialChamber', position_x=13, position_z=6.4`, inside its only door, which leads back to the crypt.

The spawns first fill within a minute of the server starting. In the crypt each Skeleton is an elite one time in four and each Skeleton Warrior three times in ten; the Graveyard's own spawns make none. `entities().filter((e) => e.rank === 'elite')` lists them with `trait` `'stony'` or `'shielded'`. Targeted, its plaque and the target frame read "Stony Skeleton" or "Shielded Skeleton Warrior", a column of sandstone or ice light stands round it, and `effects(id)` reads its trait's effect with no `seconds`. With no elite standing, drive a Skeleton off: its spawn refills it 45 s later (a Warrior 75 s) and rolls again.

**The Necromancer.** It stands in the burial chamber, `{ kind: 'monster', name: 'Necromancer', rank: 'boss' }` in `entities()`, and once driven off lies `fallen` for 2 minutes, fades away, and comes back only 10 minutes after its fall. Its chamber is the spawn area, x 1.28 to 9.6 and z 1.28 to 10.24, which it and its Skeletons never leave, so from the relocation point it stands in view and leaves the player be. It chases a dreamer who steps inside within 6 m of it. 4 s into a fight, while a dreamer stands within 4 m of it, it wails: `telegraphs()` gains `{ kind: 'wail', casterId: <its id>, x, z, radius: 4, seconds }` with `seconds` about 2.5, a red circle fills on the ground round where it stood, and it plays its long cast. A dreamer whose center is still inside as `seconds` reaches 0 loses 45 health and 15 balance in `energy()`, and falls if that was the last of it; one who stepped out loses nothing. It wails again 10 s after each wail strikes. As the fight begins and every 15 s, it calls up two Skeletons 1 to 3 m from it, up to four of its own, each rising in a ring of green light. Once every dreamer has left its chamber or fallen, it holds where it stands, and 5 s later, with no dreamer back in the fight, it gives the fight up and its Skeletons crumble into green light and sink away, gone from `entities()` at once and never `fallen`; a dreamer it chases again before then finds them still there. Given up, it walks back to where it stood before the fight and is whole again within about 8 s. Until it rests there, every swing, bolt, Weaken, or Bind at it shows "evaded" and does nothing. Driven off, its Skeletons crumble with it, and each dreamer who shared it rolls four times for third-ring drops, mostly uncommon and rare. For a dreamer with a role, each of its armor and jewelry drops is an epic piece of that role's set one time in two, `{ rarity: 'epic', line: <role> }` in `loot()`, named after their line's design ("Linen Wimple" for a Healer's cap).

A fresh dreamer barely scratches its 900 health, and it is whole again each time it gives the fight up, so fight it with two prepared dreamers in two sessions ("Two players in view of each other"): a Fighter with Strike 5 and a tier-3 war axe, and the Healer from "Give a character a role, ranks, or pools", whose block runs here without its line that lays a dreamer down. With both sessions closed and the checkpoint waited for, as there:

```bash
docker exec -i somnio-pg psql -U postgres -d somnio -v ON_ERROR_STOP=1 <<'SQL'
BEGIN;
UPDATE characters SET role='fighter' WHERE name='<fighter>';
INSERT INTO character_ranks (character_id, teaching_id, rank, practice)
  SELECT id, 'strike', 5, 0 FROM characters WHERE name='<fighter>'
  ON CONFLICT (character_id, teaching_id) DO UPDATE SET rank = EXCLUDED.rank;
DELETE FROM items WHERE character_id=(SELECT id FROM characters WHERE name='<fighter>') AND equipped_slot='mainHand';
INSERT INTO items (id, character_id, base_id, tier, rarity, affixes, equipped_slot)
  SELECT gen_random_uuid(), id, 'war-axe', 3, 'common', '[]', 'mainHand' FROM characters WHERE name='<fighter>';
UPDATE characters SET space='GraveyardBurialChamber', position_x=13, position_z=5.6 WHERE name='<fighter>';
UPDATE characters SET space='GraveyardBurialChamber', position_x=13, position_z=7.2 WHERE name='<healer>';
COMMIT;
SQL
```

Log both in. The Fighter presses the Necromancer at `screenPoint(id)` (target, gaze lock, slot 1, and the walk into reach in one press, see "Select, and slot 1"); the Healer right-presses the Fighter and switches Mend on with the 1 key, mending from up to 3 m away, and stays out of the circle. Each steps out of a circle once `telegraphs()` lists one, and a Fighter who falls to a wail is raised by the Healer as in "Mend and raise". Driving it off still takes minutes.

**Memor's chain.** Memor, the priest (`npc:Graveyard/memor`), stands beside the church at `(-51.88, 18)` in the outdoor space, west of the relocation point on the Graveyard's road, past the arched gate. He gives three quests, each once the one before it is turned in, and takes each back: "Restless Graves" (`'restless-graves'`, drive off 4 Skeletons in the Graveyard; 60 coins and 30 practice), "Cracked Skulls" (`'cracked-skulls'`, gather 3 Cracked Skulls from Skeleton Warriors; 90 coins and 40 practice), and "Into the Crypt" (`'into-the-crypt'`, drive off the Necromancer; 250 coins, 60 practice, and a third-ring item: for a dreamer with a role, an epic piece of that role's set, which its reward line calls "a piece of your role's set"). Take and turn in each at his panel as in Libus's errand. A Skeleton driven off elsewhere, such as in the crypt, does not count toward the first.

A trophy drops only for a dreamer holding a quest that still gathers it, as a drop of their own beside the nightmare's gear: `loot()` lists it as `{ kind: 'trophy', monsterKind: 'skeleton-warrior' }` lying as its cracked-skull model with its name ("Cracked Skull") drawn in common white under it, so press its `label` or its `model`. Picking it up never needs room in the bag and leaves `inventory()` as it was; the chat says "Cracked Skull picked up." and the quest's `progress` rises by one.

To start further along the chain, mark the quests before it turned in, with the sessions closed and the checkpoint waited for as in the role recipe. This replaces the character's whole quest log:

```bash
docker exec -i somnio-pg psql -U postgres -d somnio -v ON_ERROR_STOP=1 <<'SQL'
BEGIN;
DELETE FROM character_quests WHERE character_id=(SELECT id FROM characters WHERE name='<character>');
INSERT INTO character_quests (character_id, quest_id, state, place)
  SELECT id, q, 'done', p FROM characters, (VALUES ('restless-graves', 0), ('cracked-skulls', 1)) AS v(q, p) WHERE name='<character>';
COMMIT;
SQL
```

A held quest's row is `state='active'` with `progress` a JSON array of a count per objective (`'[2]'`), and `place` orders each state's rows from 0. A row the server cannot read refuses the join, and the character card says "Could not enter the world. Try again."

**A trial that forbids striking.** Sana's trial (`'healer-trial'`, walk into the North Wood and come back) carries `withoutStriking`: while it is held, `engageAction()` reads `undefined` at a nightmare, and slot 1 cannot switch on there and goes off if it was on. Slot 1 then shows Attack grayed out at a nightmare, and its tip says in red "Not while a quest forbids striking".

**Render a staged scene without a server.** To screenshot any sector with figures placed by hand, such as stills for a prototype, draw it from an `eval` on the dev page. It needs no gameplay server and no login. Wait for Step 4's prewarm gate first, then run an async IIFE from a script in the session scratchpad with `agent-browser eval --stdin`. The working tree stays untouched.

- **Modules.** Import `/src/scene/worldScene.ts`, `/src/scene/modelAssets.ts`, and `/src/scene/cameraRig.ts`. `@somnio/core` alone has no fixed dev URL, because Vite serves it from a machine-specific `/@fs/<absolute path>/packages/core/src/index.ts`: fetch `/src/scene/worldScene.ts` as text, take the import URL that ends in `packages/core/src/index.ts`, and import that. A bare `import('three')` from an `eval` fails ("Failed to resolve module specifier"), so take three's URL from that text too: the whole one ending in `/deps/three.js` with its `?v=` query, which starts `/node_modules/.vite/` on the default cache and `/@fs/` on a cache of its own outside the checkout, so it loads the same module instance the scene uses.
- **Sectors.** Fixtures load from core's `/@fs` URL with `src/index.ts` replaced by `fixtures/sectors/<Name>.somnio-sector`. Read each with `core.readSectorFile(text, name)` and draw it with `scene.addSector(core.sectorView(sector))`. Any file inside the repo fetches this way, committed or not. To draw sectors that exist only in memory or outside the repo, such as lands a generator variant composed in a scratch run, put each one's file text in a name-to-text map. Prepend `window.__texts = <the map as JSON>;` to the script, and read the text from that map in place of the fetch.
- **Scene and renderer.** Build `new WorldScene(new HttpModelAssets(registry), registry, innerWidth / innerHeight, false)` (the last argument is reduced motion) with `registry = core.bundledModelRegistry()`, and `await scene.prewarm()`. Draw through `createWorldRenderer(canvas)` and `sizeWorldRenderer(renderer, innerWidth, innerHeight)` onto a fixed, full-window canvas above the page. `sizeWorldRenderer` takes no canvas, and passing one leaves a blank frame with no error.
- **Figures.** Call `scene.placeEntity({ id, kind, characterModelId, people, outfit, name, position: { x, z }, facing, gait: 'walk', radius: 0.3, condition: 'hale', service: undefined })`, with `people` and `outfit` `undefined` for an NPC or a nightmare. Stage dreamers as `'peer'`: the camera follows a `'player'` every tick and overrides the framing. A dreamer takes `characterModelId: core.peopleBody(registry, people)`, a `people` of `core.PEOPLES`, and an `outfit` of `{ slot, baseId, tier, line? }` pieces in slot order (`[]` for the body's base clothes). The registry's `peoples` table gives each people's body and scale, and its `wardrobe` table each armor and jewelry base's pieces per tier, and per role line at each of `SET_TIERS`. The worn pieces load and dress the body over the next ticks, which `isSettled()` waits for. With no `enterSpace` the scene has no walk surfaces, so every figure stands at height 0, even on stairs or a plinth.
- **Drops.** Call `scene.showLoot({ lootId, x, z, contents })`, with `contents` an item `{ kind: 'item', baseId, tier, rarity, line? }`, `line` on an `'epic'` alone (armor and jewelry lie as their design at that tier, a set piece as its line's) or a trophy `{ kind: 'trophy', monsterKind }`. `scene._viewportPointOfLoot(lootId, 'model')` is defined only once the drop's model has loaded and is drawn, the signal `loot()` reports `model` from, though in normalized device coordinates (−1 to 1) where `loot()` gives CSS pixels. `'label'` gives where its name is drawn. To judge a registry change, build a second scene in the same page from a copy of `core.bundledModelRegistry()` with the change undone, such as its new rows filtered out, as the control.
- **Combat effects and marks.** Call `scene.showBlow(attackerId, targetId, hit, evaded)` to play the attacker's swing and, on a miss, raise the miss word over the target as the blade lands ("evaded" with `evaded` true). Call `scene.showAbility(entityId, abilityId, targetId)` to play an ability's look, such as Challenge's "!" over each nightmare in range. Both start nothing after 1.5 s without a tick, as in a stalled tab, so tick at least once just before each call. Their meshes hang under `scene.scene.getObjectByName('somnio-combat-effects')`. Call `scene.showQuestMarkers(new Map([[carrierId, marker]]))` to hang a quest mark on the carrier, `marker` being `'offer'`, `'turnIn'`, or `'inProgress'`. A nightmare shows its plaque only while it is not hale or is targeted, so place it with `condition: 'grazed'` to see one.
- **Framing.** Set `scene.camera`'s `left`/`right`/`top`/`bottom` from the rig's `frustumBounds(scale, aspect)`, its position from `cameraPosition({ x, y: 0, z })`, then `lookAt`, `updateProjectionMatrix`, and `scene.anchorSunShadow({ x, z })`.
- **Light.** Call `scene.setClock(worldSeconds)`, counting from `14515225200`, 07:00 on the first day of year 500: subtract or add 3600 per hour.
- **Capture.** Call `scene.tick(dt)`, `scene.drawSunSnapshots(renderer)`, and `renderer.render(scene.scene, scene.camera)` once per `requestAnimationFrame` until `scene.isSettled()` is true, then for about 30 frames more, before the screenshot. The ground is painted and its grass placed in workers, which answer between frames, one sector's grass sent a tick, so a fixed run of frames in one turn of the event loop captures a flat, bare floor. The extra frames let models resolve and pose.

**Verify the asset pack resolved.** `agent-browser eval 'window.somnio.placeholderObjectCount()'` — non-zero means models are missing or a registry id has no matching stem. Read it only once Step 4's gate has passed: with no scene it returns `0`, which is indistinguishable from success.

A `0` proves only that the models resolved, not that anything drew. A lit material whose shadow map is missing draws nothing, with no console error. Judge what draws from a screenshot. Include a fresh page whose first view is outdoors, such as the splash's first shots, because a run that starts in a room can miss a fault that only shows outside.

## Notes

- Write each `agent-browser` command out in full. zsh does not word-split a variable, so a prefix kept in one fails: `agent-browser $S click @e3` with `S="--session a"` passes `--session a` as one argument, and `$A click @e3` with `A="agent-browser --session a"` looks for a command of that whole name.
- To take a ref out of `snapshot -i` output, use `sed -E 's/.*ref=(e[0-9]+).*/\1/'` on the matching line. `grep -o 'e[0-9]*'` also matches the "e" of "ref=" and gives "Unknown ref: e".
- Wrap any `eval --stdin` script that awaits in an async IIFE. `eval` runs a script body, not a module, so top-level `await` and top-level `return` both throw a `SyntaxError`.
- An `eval` whose promise awaits longer than about 25 s never returns, and its `agent-browser` process hangs. Keep each eval's awaits to 12 s or less, and run several evals from the shell for a longer hold. A press held down stays held across evals, until its `pointerup` or a hidden tab.
- Gate every wait on a predicate over `window.somnio`, not a sleep. Model prewarm makes first-load timing variable.
- A tap that silently walks nowhere is usually the input gate, not broken input. The frame loop requires `attached` and no overlay; check `window.somnio.overlay()` first. Then read `walk()`: `undefined` straight after the tap means the press made no walk: it landed on a body the player already stands in reach of or one a press only selects (see "Select, and slot 1"), or it came before the first join, and a path that stays empty means no way was found, often just after `enterSpace` while the sector's walk raster is still being computed. Each frame's elapsed time is clamped to 100 ms, so a slow frame never teleports the player.
- Before blaming movement for a player who looks trapped, check that the client still ticks. Wrap `GameplayPredictor.prototype.runTick` from `/src/client/predictor.ts`, as the bubble recipe wraps `placedBubbles`, so each call counts a tick and records `this.walk?.kind` and `this.walk?.searches`, which `walk()` leaves out. Sample that record on a `setInterval` over a few seconds, not on `requestAnimationFrame`, which stops in a hidden or frame-held page. Record `document.visibilityState` and each sample's distance from `player()` to the bodies in `entities()` alongside. A hidden tab still ticks: its timer wakes about once a second and runs a 0.1 s tick for each tenth of a second slept, so the count arrives in bursts. A headless page that stops ticking looks like a body trap: the walk stays under way, nothing moves, and the tick count and the searches stand still. A real trap keeps ticking while the searches climb until the walk ends.
- A fallen player moves only as another dreamer drags them (their own entry in `entities()` has `condition: 'fallen'`). A winded one (`winded()`) and one dragging a body are held to `walk` whatever Run says.
- Enter, while the world has the keyboard and no focused control takes it, opens the chat with its field focused; Enter there sends the line and closes it, and so does Escape without sending. The open chat leaves the gate open, so a walk goes on while the player types. R, F, and `Digit1`–`Digit6` type into the field then instead of toggling Run, the facing, and slot 1 or using an ability.
- Activate a DOM control with a real pointer gesture on a ref from a snapshot: `agent-browser click @ref` for a panel button or a tab of the Character window, opened from the Character button right of the Spirit globe. A mouse's click on an item does nothing; `agent-browser dblclick @ref` on an item does its action at once and leaves no card open; on the purse it says the coins in the chat. On a finger's layout a tap on an item opens its card (`.hud-item-card`, a dialog named for the item) with its icon, rarity, slot, and stat lines and its buttons: Drop and Equip on a carried item, with "Sell for Nc" after them at Mercus's shop, disabled while a trade holds the lock, and Unequip on a worn one, which is disabled and says "Your bag is full." while the bag is full. A second tap on the item, a press anywhere else, or Escape closes the card, and Escape closes it before the window. Enter on a focused item opens its card with its button focused, and Enter on the purse says the coins. Hovering an item shows its tip with the same lines and how to act on it. A control replaced by a re-render between press and release never gets its click. A real gesture shows that, and `element.click()` in an `eval` hides it, because it lands in one tick. `agent-browser dblclick` sends one click with `detail: 2`, not two clicks, so a double click on a button (a trade the lock should let through once) needs `mouse move` to the button's center, then `mouse down` and `mouse up` twice, in one `agent-browser batch`.
- Confirm a new or moved clickable HUD control with a real `agent-browser click` on it. The web unit suite runs under happy-dom with none of the HUD's CSS loaded and no hit testing, so a `pointer-events: none` rule that wins over the control, such as a later rule of equal specificity for another class the control carries, passes every unit test while no real click reaches it. `agent-browser click` refuses a covered target with "covered by <element>", which names what takes the click.
- Test a panel while balance is recovering, when `energy` frames arrive several times a second. Away from nightmares only running drains balance, and one run drains little. Drain with Run on and repeated short walks back and forth within 2 m of the NPC (taps on the ground either side of the player), then open the panel with a press at the NPC and press its button in the very next call: balance is back to full in about eight seconds.
- A carrier's panel (a master's, Mercus's, a quest giver's, or the bounty board's) stands down the right edge. On a mouse in a window at least 760 px wide (`BESIDE_CARRIER_PANEL_WIDTH` in `hud.ts`), every window stands to its left, so a real click on an item in the Character window reaches it with the panel open. In a narrower window, and on a finger, a window and the panel take turns: the panel opening closes the windows, and a window opening closes the panel, so widen the viewport when a test needs both. Mercus's shop works differently. On a wide mouse window, opening his panel also opens the Character window on its Items tab, where a right-click or double-click on a bag item sells it. Elsewhere his panel's "Sell from bag" brings the Character window in on its Items tab in the panel's place. The shop stays open meanwhile, so `servicePanel()` still reads his id, and closing that window brings the panel back. The panel's body scrolls and keeps its offset across rebuilds, so in a short window its first lines can be scrolled out of view; that is not a defect.
- `agent-browser mouse wheel` over the chat scrollback does not scroll it in a headless session: its `scrollTop` is unchanged even when read after a pause. To scroll it to a given offset, set its `scrollTop` from an `eval` (`document.querySelector('.chat-scrollback').scrollTop = 40`). The play field's zoom still takes the wheel.
- Navigating the game tab to `about:blank` (`agent-browser open about:blank`) leaves its gameplay socket open, and the server keeps the player logged in. To log that player in again, close the session (`agent-browser --session <name> close`) and wait as in the relocation recipe.
- Bodies standing on one spot (a bot on the spawn) overlap on screen, and a press at `screenPoint(id)` reaches the body nearer the camera. Aim a little beside it, on the side away from the other body, and confirm the press reached the intended entity: `target()` for a selection, `servicePanel()` for a carrier. A press at another body's `screenPoint` never picks the player's own, which is left out of the pick.
- Separate `agent-browser` calls are slow enough to miss a short server window, such as letting go before a 6 s raise finishes. Do the timed steps inside one `eval`, within the 12 s limit on its awaits.
- Esc takes one thing away at a time during a session: the chat, a phone's menu sheet, an item carried in the Character window, an item's card, the newest open window, a carrier's panel, the walk under way, autorun included, along with a follow and the pickup queue even while the player stands (a leap runs on), then the target, and only then does it open the game menu. A press held on the ground that has resolved steers on, so Escape passes over it to the target. Under a finger's or a pen's press still unresolved, Escape stops the walk. While the loading cover stands it opens the game menu at once, leaving the rest as it is. On the version-skew overlay it goes to the login overlay, and there it is inert — nothing is behind it to resume to.
- A key sent with `agent-browser press` reaches the page through CDP's `Input.dispatchKeyEvent` and never the browser's own fullscreen handling, headless or headed, so Escape never leaves fullscreen there, keyboard lock or not. Enter fullscreen with `agent-browser press Alt+Enter` or the Options overlay's Fullscreen button. Check only that the lock was asked for and resolved, by wrapping `navigator.keyboard.lock`, and that Escape walks its ladder in fullscreen. Whether the lock keeps Escape from leaving fullscreen needs a real keyboard, so leave it to the owner's preview.
- `chatHistory()` returns localized text and the client picks German from `navigator.languages`. Assert on substrings unless the locale is pinned (the German UI recipe pins it).
- Vite hot-reloads code changes. An edit to a `.ts` file made while a session is attached reloads the page: a client that did not check "Remember password" is back on the login overlay, the earlier snapshot's refs are dead, and the fields may still hold their text. After an asset-pack change, re-run `Scripts/bundle-web-assets.sh` and restart Vite — the served asset root is a copy, enumerated at startup.
- When Step 4's gate times out, read the visible notice: `agent-browser eval 'document.querySelector(".blocking-notice:not(.hidden)")?.textContent'`. The WebGL notice means the browser cannot render the world — rerun with `agent-browser --headed`, which gets a hardware GPU context. "Turn your phone sideways." means a coarse-pointer session at an upright viewport: widen it past its height.
- A headless session renders on the hardware GPU or on software GL, depending on the host. Read the renderer before measuring frame times: `agent-browser eval '(() => { const gl = document.createElement("canvas").getContext("webgl2"); return gl.getParameter(gl.getExtension("WEBGL_debug_renderer_info").UNMASKED_RENDERER_WEBGL) })()'`. When it names the GPU, frame times measured headless are representative, so treat a spike that recurs at the same trigger as real and attribute it before fixing it. When it names SwiftShader or llvmpipe, rerun `--headed` before measuring. The profiler (`agent-browser profiler start`, then `profiler stop <path>`) shows where a run's script time goes, but its CPU samples are too sparse for one frame of a few milliseconds: over about 4,000 frames only about one render in eight got a sample. For a single slow frame, wrap the calls as "Frame time" describes. The profiler's trace still rules GC in or out, since a `MinorGC` or `MajorGC` event on the main thread either lies inside a long `FireAnimationFrame` or does not.
- On teardown, close the browser sessions (`agent-browser close`, plus `--session a` / `--session b` for the two-player recipe, `--session de` for the German UI, and `--session phone` for the phone layout) and stop Vite, but keep the Postgres container so the dev character persists (see `/somnio-server`).
