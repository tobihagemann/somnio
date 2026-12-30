**Speech bubbles.** Log two players in as in "Two players in view of each other", put them where the case needs, and have the speaker press Enter to open the chat, type `/y <text>` into its field (a fresh `snapshot -i` finds it), and press Enter, which sends the line and closes the chat. Both new characters start inside `EdariaLibrary`, where each draws the other and the bubble hangs over the speaker's head. With several speakers together, each bubble takes the nearest spot round its speaker's head that is clear of heads, other bubbles, and panels, and glides back over the head once that is free. The bubbles are painted on their own canvas (`#somnio-bubbles`) over the world and under the panels. Only a screenshot shows them: `snapshot` finds no element for them, and `window.somnio` has no call that reports them.

To read what the scene computed, such as where each bubble was placed and in which mode, wrap a scene method from an `eval` on the dev server. Inside an async IIFE, `const { WorldScene } = await import('/src/scene/worldScene.ts')` returns the module the page runs, so replacing `WorldScene.prototype.placedBubbles` with a wrapper that stores its result on `window` records every frame's placements. The working tree stays untouched, and a page reload removes the wrapper. A wrapper installed before login also records what the splash reel stages, its figures' bubbles and scripted clips such as a fall, until Your Dreamers shows, or on a resume until the session attaches. To keep only what the join does, record only while `window.somnio.connectionState()` reads `'attached'`. On a resume `placedBubbles` still returns the reel's last bubbles after that, until the player's body is placed. Restart Vite first when `worldScene.ts` or anything it imports was edited since Vite started: the page then loads the module under a `?t=` URL, the plain import returns a second copy, and the wrapper on it never runs. Without a restart, import the URL the page loaded instead: `performance.getEntriesByType('resource').map((entry) => entry.name).filter((name) => name.includes('/src/scene/worldScene.ts')).at(-1)`.

- **Pinned at the edge.** Put both outdoors, further apart than the screen shows, and within a yell's 80 m. At the default zoom in a 1280×720 window the view reaches about 12 m to either side of the listener and about 10 m of ground up and down the screen, and zoomed fully out about 16 m and 13 m, so 20 m apart is enough in any direction at any zoom. The bubble pins on the line toward the speaker, as near the screen's edge as is clear of heads, other bubbles, and panels. The listener's chat line names a compass direction.
- **Past a room's wall.** Keep the listener in the room and put the speaker outdoors within about 30 m of that room's door. The starter room is 9.6 by 7.2 m, so at the default zoom the spot past its wall is on screen from the middle of the room. From the north-west corner it lies at the screen's foot, among the panels. Where a panel covers that spot the bubble pins at the edge and the chat line names a direction. The chat's lines bottom left count as a panel while they show, and every arriving line, the voice's own included, keeps them shown for another 8 s. Move the listener until the spot lies clear of them. A voice placed by the door names no direction in chat, which tells the two placements apart, and it always arrives crumbled.

Relocate with "Relocate the character". Its `sectorName()` check cannot confirm a move within the starter room, since a lost race and a self-heal land there too, so check `player()` instead.

A bubble is as tall as its lines and cuts none. Measure how NPC lines wrap in the browser, whose real glyph widths no unit test's fixed-width measure gives.

Read each NPC's greeting and steps with `node` from the sector fixtures, with their German from `packages/core/data/dialog.json`, and put a long name (twelve `M`s, what the line budget counts a `$name` as) in place of `$name`. Then open the client's login card, whose page holds the game's fonts, and, in an `eval`, run `wrapSpeech`'s greedy word wrap (`packages/web/src/scene/speechBubbleText.ts`) with a canvas context's `measureText`, in the font a spoken line takes (`bubbleFont`: 500 at 13.5 px in the text font, a yell 700) at `BUBBLE_TEXT_WIDTH` (152 px). This needs Vite and the asset pack, but no server. The script below writes the `eval` with the lines in it, and the `eval` returns the five that wrap longest:

```bash
node -e '
const fs = require("fs"), dir = "packages/core/fixtures/sectors";
const dialog = JSON.parse(fs.readFileSync("packages/core/data/dialog.json", "utf8"));
const lines = fs.readdirSync(dir).flatMap((file) => JSON.parse(fs.readFileSync(`${dir}/${file}`, "utf8")).npcs ?? [])
  .flatMap((npc) => [npc.greeting, ...(npc.dialog ?? []).map((step) => step.text)].filter((text) => text !== undefined))
  .flatMap((en) => [en, dialog[en]?.de ?? en]).map((line) => line.replaceAll("$name", "M".repeat(12)));
fs.writeFileSync(process.argv[1], `(() => {
  const context = document.createElement("canvas").getContext("2d");
  context.font = "500 13.5px " + getComputedStyle(document.documentElement).getPropertyValue("--somnio-text-font");
  const wrap = (text) => text.split(" ").reduce((lines, word) => {
    const candidate = lines.length === 0 ? word : lines.at(-1) + " " + word;
    if (lines.length > 0 && context.measureText(candidate).width <= 152) lines[lines.length - 1] = candidate; else lines.push(word);
    return lines;
  }, []);
  return ${JSON.stringify(lines)}.map((line) => [wrap(line).length, line]).sort((a, b) => b[0] - a[0]).slice(0, 5);
})()`);' "$TMPDIR/npc-wrap.js"
agent-browser open 'http://localhost:17669/'
agent-browser wait --fn 'document.fonts.check("500 13.5px \"Alegreya Sans\"") && window.somnio !== undefined'
agent-browser eval --stdin < "$TMPDIR/npc-wrap.js"
```

The wrap breaks only at spaces, which is all an NPC line needs; `wrapSpeech` also breaks a word wider than a line between its graphemes.
