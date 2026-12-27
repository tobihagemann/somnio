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

An ability's tip reads its name, its key, its cost in Spirit (`.hud-tip__fact--spirit`), its channel or "Instant", and its cooldown, both at the rank held and with the set worn (Lunge's a third shorter in the Fighters' six pieces). Then come whom it lands on, what its talent does and the held rank's line (or what a path's ability does), and in `.hud-tip__warning` why a grayed slot waits ("Not enough Spirit", "Needs the Moonstone in your off hand", "Target a nightmare in range") or "Ready in 4 s" while its own cooldown runs. An effect's tip reads its name, its seconds left, and what it does. Moving the mouse off the part, or a press, hides it. On a phone layout the tip shows after a 400 ms hold, and the click after that hold does nothing. Drive it with `pointerdown`, a wait, and `pointerup` with `pointerType: 'touch'`, then a click whose `detail` is 1. The actions, the dreamers near, and the small map press as the finger lifts, so a quick synthetic `pointerdown` and `pointerup` over one is already a press. A real touch does all of this at once (see [Phone layout](phone-layout.md)).

What a map's mark says comes up in the same element while a mouse rests on it (`map()` lists the marks, not where they lie on the page). On the big map a finger's tap says it for 4 s.
