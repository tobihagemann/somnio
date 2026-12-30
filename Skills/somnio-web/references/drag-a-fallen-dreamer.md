**Drag a fallen dreamer.** Watch the drag from the browser player and play both ends as bots from "More players without more browsers", the dragger and the fallen one, run with no step and no line (`0 0`). Run each bot once so it makes its character, then stop it. Lay the fallen one down (`health_current=0`, see "Give a character a role, a level, talents, or pools") and place all three (see "Relocate the character") before logging them in. This stage in Edaria crosses three stretches of floor on open ground: the dragger at `(4, 22.9)` and the fallen one at `(4, 23.6)` on grass, then the paved street, about z 22 to 19.5 there, and grass again north of it. The browser player stands at `(9, 19.6)` on the street. Keep to x 4: a step further east the tower or a lamp hides the body. Two bodies 0.7 m apart are in touch, which a drag needs.

A building hides a body standing north of it, close behind it on screen, and `screenPoint(id)` answers for a hidden body too. So take a screenshot from the browser player's place and find every staged body in it before driving the scene or handing it to someone.

Once the fallen one's `entity` frame has come, whose `id` is the `targetId`, the dragger's bot sends `target {targetId}`, then `drag {on: true, targetId}`. The rope leaves the hand 0.25 s later. The body lies still until the dragger is 1.2 m away, center to center, then follows. Walk the dragger north to z 16.8, which brings the body to z 18, past the street: a `move` each 100 ms, 0.1 m further each time, with `gait: 'walk'`, `facing: 180` (along the walk), and the `placementRevision` of the dragger's own last `enterSpace` or `placed`. End with `drag {on: false}`. The client keeps a body solid to its dragger, but the server does not check a bot's moves against other dreamers. So before dragging it back the other way, let go, walk the bot round it, and take hold again, or it walks through the body as no player can.

To read which sounds play and when, record them in the page. `sounds().scheduled` keeps only the last 32 cues and its times are the audio context's, so stamp each new cue with the page's clock as it appears:

```bash
agent-browser eval --stdin <<'JS'
(() => {
  window.__cues = []
  const seen = new WeakSet(window.somnio.sounds().scheduled)
  const tick = () => {
    for (const cue of window.somnio.sounds().scheduled) {
      if (seen.has(cue)) continue
      seen.add(cue)
      window.__cues.push({ at: Date.now(), cueId: cue.cueId, startAt: cue.startAt })
    }
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
  return true
})()
JS
```

Have the bot log `Date.now()` beside each frame it sends, then line the two up. A cue booked ahead, such as the rope's, is listed as it is booked, up to 0.25 s before it sounds. A drag at walking pace reads `action-rope-taut` once as the hold is taken, then `action-drag-<surface>` as the body sets out, about every 0.5 s, and at each change of floor, and nothing while the body rests. A cheer, a laugh, a cry, a push, and a sheathe or a draw read as `action-` cues the same way. All but the sheathe and the draw need the hold let go first, since the server drops an emote or a push from a dragger.
