**Zoom.** Use real wheel input over the bare play field. The client ignores a wheel event while the pointer is over a panel, so a `WheelEvent` dispatched from `eval` after the pointer last rested on a panel zooms nothing. A negative delta zooms in, toward `zoomFactor()` 1.4:

```bash
agent-browser mouse move 700 450   # a point on the canvas, clear of the panels
agent-browser mouse wheel -200
agent-browser eval 'window.somnio.zoomFactor()'
```

A pinch is two pointers down on the canvas, the second with another `pointerId` and `isPrimary: false`, then `pointermove`s with `buttons: 1` that spread them (zoom in) or close them (zoom out), then a `pointerup` for each. The pinch zooms by the ratio of the pointers' spans and walks nowhere until both are up.
