**Mend and raise.** With Mend on, a Healer mends a standing dreamer within 3 m, center to center, once a second: +10 health for 8 spirit. It waits, still on, while the dreamer is at full health or the Healer is short of spirit. With the player as their own target it mends them. At a fallen dreamer it raises them instead, only within touch (0.85 m) and with Drawing Back held. The raise takes 6 s and 40 spirit, then the dreamer stands and Mend goes on mending them.

Play the Healer in the browser and the dreamer as a bot from "More players without more browsers", run with no step and no line (`node <dir>/bot.mjs <dreamer> 0 0`). Run the bot once so it makes its character, stop it, and run the role block ("Give a character a role, a level, talents, or pools") with both sessions closed. Start the bot again and log the Healer in; both stand on the `EdariaLibrary` spawn at (3.9, 4.75). Then step off the dreamer and press them, which targets them and switches slot 1 on from within reach, in one eval:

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
