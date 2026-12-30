**Phone layout.** The client reads `(pointer: coarse)` once at startup, so launch the session with a coarse primary pointer, then size it as a phone on its side. `--args` applies only when the session's browser launches, so pass it only on the call that opens the session. A later call without `--args` keeps that browser. A call with a different value relaunches it with that value instead. `--args` splits on commas, so join two settings with one. The agent-browser config mutes every launch, with or without `--args`.

```bash
agent-browser --session phone --args "--blink-settings=primaryPointerType=2" open 'http://localhost:17669/'
agent-browser --session phone set viewport 844 390
agent-browser --session phone eval 'matchMedia("(pointer: coarse)").matches'   # expect true
```

Check a layout at 734 by 343 too, a low phone's screen inside its notch: 734 is what a page 852 px wide has between insets of 59 px. For the notch itself, size the page 852 by 343 and set the insets through the CDP route [Throttle and sample](throttle-and-sample.md) describes, on the page's session. `env(safe-area-inset-*)` then reads them:

```js
await send('Emulation.setSafeAreaInsetsOverride', { insets: { left: 59, right: 59, bottom: 21, top: 0, leftMax: 59, rightMax: 59, bottomMax: 21, topMax: 0 } })
```

The parts are:

- `.hud-strip` along the top: the own frame with small Health and Spirit bars, the target frame, the chat's icon (`.hud-chat-toggle`), and ≡ (`.hud-sheet-toggle`), which opens a sheet (`.hud-sheet`) with Players, Character, Talents, Quest log, Emotes, Map, and Settings
- `.hud-map`, the small map, in the corner right of the strip, with `.hud-clock` under it and `.hud-tracker` left of the two. With the small map off, the icon and ≡ stand in the corner and the clock under them
- `.hud-nearby`, the dreamers near, under the own frame
- `.hud-stick`, bottom left: the square a thumb may land in, with the rim (`.hud-stick__base`) and the knob (`.hud-stick__knob`)
- `.hud-thumb`, bottom right: slot 1 (`.hud-orb--act`) in the corner, slots 2–6 on an arc round it (`.hud-orb--ability` for an ability learned, `.hud-orb--empty` after them), and left of the arc's end the pickup button (`.hud-orb--pickup`, G), the next-target button over it (`.hud-orb--next-target`, Tab with no aim), and the gaze lock (`.hud-orb--lock`). There is no Walk button
- between the stick and the actions at the foot, Balance (`.hud-balance`), the level bar, and the chat's newest rows (`.hud-chat-peek`)

One window opens at a time, down the right edge, in turn with a carrier's panel there. While one is open the small map, the clock, the tracker, the icon, ≡, and the actions hide. The stick stays, but for Talents and the big map, which cover it and end its walk as they open. The big map fills the screen. Talents' Abilities tab hides only the small map and the tracker, and in a page under 800 px wide next target, pickup, and the facing lock. A shared quest's prompt, the quest line, and a banner take the middle and hide the tracker. The line and a banner wait until no window or panel is open, nor the menu behind ≡, while the prompt shows at once, right of the stick beside the window or panel, or partly over it on a narrow phone.

Bodies pick from at least 0.6 m round them. Freed, the facing follows the walk, since a finger has no cursor. While slot 1 attacks a nightmare, a tap on another lines it up in `queue()`, and a second tap takes it out. `set viewport 390 844` shows the "Turn your phone sideways." card over everything, and turning back to 844 by 390 takes it away with the game as it was, but for the stick, whose walk the card ends.

A tap on the ground still walks, so the other recipes' pointer events work here. The page has no touch input of its own (`navigator.maxTouchPoints` reads `0`), and synthetic events show nothing of what the browser does with two fingers, so drive the stick, and what another finger does beside it, with real touches.

**The stick, by real touches.** Send `Input.dispatchTouchEvent` through the CDP route [Throttle and sample](throttle-and-sample.md) describes, from one node script that holds the socket for the whole gesture. Every `touchStart` and `touchMove` lists each finger down, each with an `id` of its own, and a `touchEnd` lists only the finger that lifts:

```js
// `send(method, params)` answers on the page's session, `middleOf(selector)` gives a part's center on the page.
const touch = (type, ...touchPoints) => send('Input.dispatchTouchEvent', { type, touchPoints })
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const home = await middleOf('.hud-stick')
const thumb = (x, y) => ({ id: 1, x: home.x + x, y: home.y + y })
await touch('touchStart', thumb(0, 0))
for (const x of [5, 20, 40, 56]) { await touch('touchMove', thumb(x, 0)); await sleep(30) }
const slot = { id: 2, ...(await middleOf('.hud-orb--ability')) }
await touch('touchStart', thumb(56, 0), slot)
await sleep(60)
await touch('touchEnd', slot)        // the ability is used once, and the walk goes on
for (const x of [70, 95]) { await touch('touchMove', thumb(x, 0)); await sleep(30) }
await touch('touchEnd', thumb(95, 0))   // past the dashed ring: `walk()` reads `state: 'locked'`
```

The rim is 56 px in radius. Under 8 px off its middle is rest, up to 31 px a jog, from there a run, and a finger that lifts from 90 px on leaves the stick locked. Offsets count from the rim's middle, which is the square's for a finger that lands within 34 px of it. One that lands further out moves the rim at most 26 px each way toward it and pushes at once, so land in the middle. Read `walk()` for the stick, and `.hud-stick--held`, `--jog`, `--ready` (past the ring), and `--locked` for how it is drawn. Only the actions, the dreamers near, and the small map act for a second finger: Chromium makes no click of one while the first is down, so ≡, the chat's icon, and a window's buttons do nothing while the stick is held, which is no defect. A touch that lasts over 400 ms counts as a hold, which shows a tip and presses nothing. On a loaded computer a tap sent as two commands can take that long, so repeat one that did nothing and read how long it lasted before calling it a defect.

**The keyboard.** The browser here has none, so fake what one does to the visual viewport. Put this in the session's `--init-script`, since the shell reads `visualViewport` as it is made:

```js
window.__keyboard = Object.assign(new EventTarget(), { height: innerHeight, offsetTop: 0, scale: 1 })
Object.defineProperty(window, 'visualViewport', { value: window.__keyboard })
```

Open the chat, then bring the keyboard up by 190 px. `.hud` carries `hud--typing` while it is up, and setting `height` back to `innerHeight` with another `resize` puts it away:

```bash
agent-browser --session phone eval '__keyboard.height = innerHeight - 190; __keyboard.dispatchEvent(new Event("resize"))'
```

How a real keyboard and two real thumbs behave is for **Check on a real phone**.
