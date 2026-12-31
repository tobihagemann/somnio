**More players without more browsers.** When a case needs several real players on screen at once (crowded bubbles, a shared fight), run each extra player as a small Node script beside one browser session. For how bodies look alone, "Stage bodies without a fight" needs no accounts. Node 24 has a global `WebSocket`. Register the accounts over the wire first (Step 3), then per player:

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
  // The account's characters: make one called `name` the first time, then play the first one.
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

For a crowd of hundreds, hold every bot's socket in one Node process rather than one process per bot, and open them in batches that log in before the next batch dials. The server holds at most 128 sockets awaiting login, and 8 per address while `SOMNIO_TRUST_PROXY` is set (the compose topology sets it). It answers past those caps with 503 or 429, and closes a socket not logged in within 30 s. A logged-in socket that has joined no character is closed after 10 minutes without a request. At most 128 may wait so at once, and 8 per address while `SOMNIO_TRUST_PROXY` is set. A login past either is closed 1013, so have each bot pick its character as soon as `characters` arrives. Register the accounts over the wire one after another first, give their emails a shared prefix, and delete them afterwards with `DELETE FROM accounts WHERE email LIKE '<prefix>%'`. To count or size the frames the browser player receives, wrap the `onmessage` setter on `WebSocket.prototype` from an `eval` before logging in, so the game's socket reports each frame to the wrapper. On the Vite dev server its HMR socket also sends, a ping about every 30 s, so a wrapper of `send` keeps only the socket whose URL path is `/ws`. A remembered session opens its socket at page load, before any `eval` runs, so log in without "Remember password" for this, or install the wrapper with `--init-script` as Step 4 describes.

Bots can fight a nightmare to check a server rule live, such as who shares it when it is driven off. A bot fights through the client's frames: `target {targetId}`, `engage {on}`, and `useAbility {abilityId}`. A swing lands only inside the arc of the facing last reported, so a fighting bot re-sends a `move` to its own position about every 300 ms, with its `placementRevision` and `facing` toward where the nightmare stands now: its `entity` frame, then each `moves` entry for its id, as a heading of `atan2(dx, dz)` in degrees (0 = south, 90 = east). A dreamer with no role falls to a meadow's three Ghosts before driving one off. So once each bot's first login has made its character, stop the bots, wait for the checkpoint, and give them their kits with the SQL of "Use an ability" and "The Healer's and the Mystic's kits" before logging them in again. A Mystic's Bind roots the nightmare for 3 s at rank 1, a second longer per rank, on a 15 s cooldown, so cast it just before the last blows to keep each body's distance at the drive-off where the case puts it. The Mystic has then fought the nightmare and shares it wherever they stand, so test the share radius on a bot that never acts on it. Pick the nightmare from `entity` frames by `name` and distance, since a bot also holds the monsters of touching sectors: a bot in the West Meadow sees the Graveyard's Skeletons. Report each step as a `run` of at most 1 m, 0.4 s apart, well within the movement allowance. Read who was paid from the `loot` frames each bot is sent as the nightmare's `condition` turns `fallen`: the `amount` of those whose `contents.kind` is `'coins'` add up to its share, and its `inventory` shows them only once it picks them up.
