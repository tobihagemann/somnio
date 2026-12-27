**Crash the graphics process.** Run this after a change to anything drawn once and kept: a map, a legend's picture, a portrait's still, a texture made in the page. Crash the browser's real graphics process. A loss through the `WEBGL_lose_context` extension passes where a crash fails: it takes the world's context alone and leaves every 2D canvas its picture, and after it Chrome still copies the world's canvas with `drawImage`, which after a crash stays blank until the canvas is given its size again.

Write two files to a directory of your own. `watch.js` records what every canvas hears, those off the page included:

```js
window.__back = []
const known = new WeakSet()
const getContext = HTMLCanvasElement.prototype.getContext
HTMLCanvasElement.prototype.getContext = function (...args) {
  if (!known.has(this)) {
    known.add(this)
    for (const type of ['contextrestored', 'webglcontextrestored'])
      this.addEventListener(type, (event) => {
        const where = this.isConnected ? (this.closest('[class]')?.className ?? this.id) : 'off the page'
        window.__back.push([type, event.isTrusted ? 'browser' : 'client', where, this.width])
        if (window.__asSafari && type === 'contextrestored' && event.isTrusted) event.stopImmediatePropagation()
      }, true)
  }
  return getContext.apply(this, args)
}
```

`crash.mjs` sends the crash to the browser itself, with no `sessionId`:

```js
const socket = new WebSocket(process.argv[2])
await new Promise((resolve) => (socket.onopen = resolve))
socket.send(JSON.stringify({ id: 1, method: 'Browser.crashGpuProcess' }))
setTimeout(() => process.exit(), 1000)
```

Take a fresh `--session` for each crash, whose first command carries `--init-script <directory>/watch.js`, as Step 4 describes. Log in, bring what is under test on screen, and take a screenshot. Then crash it, and take the second screenshot once the last picture had time to come back:

```bash
node <directory>/crash.mjs "$(agent-browser --session <name> get cdp-url)"
agent-browser --session <name> wait --fn 'window.__back.some(([type]) => type === "webglcontextrestored")'
agent-browser --session <name> wait 2000
agent-browser --session <name> eval 'JSON.stringify(window.__back)'
agent-browser --session <name> screenshot <directory>/after.png
```

The canvases come back before the world does, in all within about 8 s. An entry reading `browser` says that this canvas lost its picture, so a check on one without such an entry proves nothing. The entries reading `client` are the game's own, sent to every canvas of the HUD on the world's event. Compare the screenshots: the world, the maps with their cloud and pins, the legend, and each portrait, those of the dreamers near the player last. What the world draws from canvases off the page, such as the quest marks over heads and the glow of flames, is known to stay gone until a reload.

Safari fires no `contextrestored` for a 2D canvas, so there the HUD draws anew on the world's event alone (`AppShell`). To imitate that in Chrome, run `agent-browser --session <name> eval 'window.__asSafari = true'` before the crash. Each `browser` entry of a 2D canvas is then kept from the client, and everything has to come back by the `client` ones.
