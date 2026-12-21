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

To land a frame at a chosen moment, such as an `ability` frame once the tab has been hidden past 1.5 s, or to stage a slow answer, hold the inbound frames. Wrap the `onmessage` setter on `WebSocket.prototype` before logging in, as "More players without more browsers" describes, so the game's handler runs behind a wrapper that, while a hold is on, queues each message and on a timer hands the queue to the real handler in order. Queue every frame during the hold, not only the one under test, so none overtakes another. A really hidden tab fires its timers at most about once a second, so allow that slack in the release time. Confirm the hide from the game tab itself: have a `visibilitychange` listener there, such as the one above, also record `document.visibilityState` and `performance.now()` on each change, and reading that record after the return shows how long the tab was hidden when the held frame was released. The same wrapper, installed with `--init-script` as Step 4 describes, holds a page-load resume pending from its first frame. The server closes a socket not logged in 30 s after it opens, and the client sends its redeem only once `hello` is handed over. So release `hello` within that time, or the held resume ends on the login card. Frames held after the login are not bound by it.

A race between the player's own `move` reports and a seat or posture change the server made, such as a slide along a bench or a stand-up under way, does not happen on localhost, where every answer arrives before the next report. To reach it, defer every inbound frame by the same 100-300 ms in that wrapper, so their order holds. For an animation check (a blend, a pose change, a flinch), judge continuity by what is drawn: each frame's bone rotation steps and the node's and hips' world steps, against the same clip's own motion at full weight. A clip's weight changing fast is no defect, since a clip taking over rises as fast as the others fall. Stage what live play rarely lines up, such as a flinch on a fading flinch, two postures inside one hit-pause, or a raise during a fall, by calling `showBlow`, `updatePosture`, and `updateCondition` on a staged `scene` (see "Render a staged scene without a server", whose "Modules" bullet imports it and whose combat bullet says when to tick before `showBlow`).

For a check that needs a really hidden tab, such as the walk timer's real cadence, open the session `--headed` from its first command. There, a second tab in front fires `visibilitychange` on the game page and stops its `requestAnimationFrame`; switching back makes it visible again. Tab ids are the `t<n>` ids `tab list` prints, and positional integers are refused. An `eval` sent while the blank tab is in front runs in that tab, so switch back before reading `window.somnio`.

```bash
agent-browser --session a --headed open 'http://localhost:17669/'
# log in, then:
agent-browser --session a tab new about:blank   # the game tab is now hidden
agent-browser --session a tab t1                # t1 in a fresh session; otherwise the game's id from `tab list`
```

In a really hidden tab a walk along a path goes on, driven by a timer that wakes about once a second, so for the first five minutes the player keeps up with the clock. Each wake walks at most 2 s (`MOVE_ALLOWANCE_SECONDS`, what the movement allowance holds). After five minutes hidden, Chrome wakes the timer about once a minute, so the walk then covers 2 s a minute.
