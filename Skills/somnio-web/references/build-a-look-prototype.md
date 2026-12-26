**Build a look prototype.** To settle a look before building it, make one HTML page that opens from `file://` and uses the real art. Pick the smallest part of the game that shows it: the scene, the HUD, or a still picture. The art is private, so write the page to a gitignored folder and never commit it. Keep generated layouts and the page's sources beside it.

A `file://` page cannot fetch the files beside it, so a small builder script inlines the art:

- pack GLBs from `packages/web/public/assets/Models` as base64, which `GLTFLoader.parse` takes as a decoded `ArrayBuffer`
- a kit's `.gltf`, with each `buffers[].uri` and `images[].uri` rewritten to a `data:` URI, parsed as a JSON string
- a texture a GLB names outside itself, such as Kenney's `Textures/colormap.png`, through `LoadingManager.setURLModifier`

On a page that does not bundle `WorldScene`, load three through an import map pinned to the version in `packages/web/package.json`. Escape `</script` in everything inlined.

**The scene.** Bundle the real `WorldScene` rather than redrawing it: a Vite library build (ES, `codeSplitting: false` in the output options) of an entry outside the checkout, run from `packages/web` with `../../node_modules/.bin/vite build --config <path>`. The config sits outside the checkout, so export a plain object, and alias `@/`, `@somnio/core`, `@somnio/protocol`, and `three` to absolute paths. Set `publicDir: false` and an `outDir` outside the checkout, or the build empties `packages/web/dist` and copies the whole asset pack into it. Take `THREE` from the bundle, so the page holds one copy.

- `HttpModelAssets` reads its files with `fetch`, which three's `setURLModifier` never sees. Before building it, wrap `window.fetch`: answer `/assets/Models/manifest.json` with `{}`, `/assets/Models/<stem>.glb` with a `Response` of the inlined bytes, and a stem left out with a 404. Pass every other URL on, since three fetches `blob:` and `data:` URLs too.
- Give each `WorldScene` on a page an `HttpModelAssets` of its own. `wardrobe.ts` drops a worn piece's image once its scene has copied it, so a second scene sharing the loader never finishes.
- Give every placement made by hand `elevation: 0`. Without it a lamp's light position is NaN and the scene draws black.
- Set `window.Worker = undefined`, so the ground is painted inline. A module worker cannot start from `file://`.

**A whole HUD layout.** Build an entry that imports `chrome.css`, `hud.css`, `GameHUD`, and `ServicePanel` as a Vite `iife` library, feed it sample frames, and show it over a still picture of the world, in an iframe so that a width switch resizes it. Mark `/assets/` URLs, and those of the page's own pictures, `external` and inline them after the build. Only `@` needs an alias when the entry lies inside the checkout.

**One panel.** Inline `packages/web/src/ui/chrome.css` and `hud.css` with their `/assets/UI/` URLs as data, and use the real class names (`fantasy-panel`, `hud-window`, `hud-tracker`, `service-panel`, `chat-line`). `GameHUD` sets positions at runtime, so pin them in the prototype. The game's CSS styles every `button`, so give the prototype's own controls `all: unset`.

**One part over the real HUD.** Capture each state from the running client at each width as a JPEG, read the rects of what is open from the page, and draw only the part under test over the picture with the game's CSS. To show a window over it, lay a crop of the same picture on top. Sample the widths where the outcomes differ, not only the ones named.

Then check it:

- Take every distance and speed from the game's constants, never from a guess.
- Check which way a body turns with a heading readout, since a wrong sign looks plausible in a still.
- Expose counters on `window` for numeric checks. Headless `agent-browser` renders the WebGL.

To try it on a phone, serve the folder with `python3 -m http.server <port>` and open the Mac's address (`ipconfig getifaddr en0`), since a `file://` page cannot reach a phone. An import map's CDN needs the phone online.

For real screenshots while someone else uses the checkout, export a commit with `git archive`, copy `node_modules` and `packages/web/public/assets` into it, and give it a database, a server port, and a Vite port of its own. A stage before login needs only Vite.
