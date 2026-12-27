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

A `pointerdown` dispatched on the canvas reaches it even where a panel covers that point, which a real press could not; check `document.elementFromPoint(at.x, at.y)` is the canvas when the case is about what a player can reach. The view shows 14 m of ground top to bottom at the default zoom, so walk further in several taps, each at a point still on screen. A tap on a body walks the player to it and acts there instead (see "Select, and slot 1"), so aim beside one. A press on the ground drops a green ring there, which follows a held press and stays at the walk's destination after the up, lifting away when that walk ends or the next press lands; only a screenshot shows it.

The gait is a run at 3 m/s. Walk, a jog at 2 m/s, is a toggle, and `walking()` reports it. Switch it with the Walk button at the end of the belt (`.hud-slot--walk`; a phone layout has none, since a small push of its stick jogs), or with a `keydown` on `window` with `key: 'r'` while no overlay is up and the chat field is not focused, and no Alt, Ctrl, or Cmd is held. A braced player jogs at 2 m/s and a dragger walks, whatever it says. The facing is held by default, whatever the cursor does. With no target the player faces the way they walk and keeps that facing once they stop. With a nightmare targeted they face it walking and standing, and a dreamer or an NPC only while they stand (see "Select, and slot 1"). F frees it (see "Select, and slot 1"). Freed on a mouse, the player faces what lies under the cursor, walking and standing: another body's feet, else the ground point a press there would steer to, and over their own body the way they walk. The press and every `pointermove` over the canvas set that point. The cursor stays where it last was on the page while the camera follows the player, so a freed player walks a turning path partly sideways or backwards, and slower. Send a `pointermove` (with `buttons: 0`, and no press down) toward where a freed player should face. On a phone layout a freed player faces the way they walk. A tap on the ground walks there too, but players walk by the stick, so judge a phone's play with the touches [Phone layout](phone-layout.md) describes. A tap on the ground does nothing while the stick is held.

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
