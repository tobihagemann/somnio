**Frame time.** Check a change against the frame budget in `packages/web/AGENTS.md` ("Frame budget"). Check the load first (`uptime`): simulators or a build running beside the browser make every part of the frame about 2.5 times slower, so compare only figures taken in one sitting. Read the script's share with `frameStats()` after standing about five seconds in the scene, since its window starts with the page load's frames. Read `drawCallsMax` from a steady window too. The first frame after a gap of 4 s or more (a hidden tab, a stall) captures a whole sun snapshot, so a window that holds one reads it inflated. For the GPU, `gl.finish()` returns before the GPU does on ANGLE Metal, and `EXT_disjoint_timer_query_webgl2` overstates. Instead, capture the shell once and time bursts of renders, each closed by a one-pixel `readPixels`, which waits for the GPU:

```js
(async () => {
  // After an edit Vite stamps the module with `?t=`, so import the URL the page loaded.
  const url = performance.getEntriesByType('resource').map((e) => e.name).filter((n) => n.includes('/src/ui/appShell.ts')).pop();
  const { AppShell } = await import(url);
  const shell = await new Promise((resolve) => {
    const onFrame = AppShell.prototype.onFrame;
    AppShell.prototype.onFrame = function (ts) {
      AppShell.prototype.onFrame = onFrame;
      resolve(this);
      return onFrame.call(this, ts);
    };
  });
  const { renderer: r, scene: s } = shell;
  const gl = r.getContext();
  const sync = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
  const burst = () => {
    r.render(s.scene, s.camera);
    sync();
    const t = performance.now();
    for (let i = 0; i < 60; i++) r.render(s.scene, s.camera);
    sync();
    return (performance.now() - t) / 60;
  };
  const runs = Array.from({ length: 7 }, burst).sort((a, b) => a - b);
  return runs[3].toFixed(2) + ' ms a frame';
})()
```

The bursts time a frame that captures no sun snapshot, as most frames do. A frame that does capture adds a render of its own before the world's, one shadow pass of half the static casters. To time that, run `s.markStaticShadowsDirty(); s.drawSunSnapshots(r);` before each render of a burst. That times the usual split capture. A whole capture draws every static caster in one pass instead. A reveal takes two such passes. While the sun follows a fast clock, it takes one on each frame its snapshot is stale, as each frame its direction moves, and none while it stands still, as at night.

To weigh a scene change, toggle it between bursts in the same `eval`, A, B, A, B, rather than across reloads. To catch a program compiled at first sight, read `frameStats().programs` before and after walking somewhere new. A rise means something `WorldScene.prewarm` should have compiled, except a ground's: each set of floor materials a field carries compiles a program of its own as its sector arrives, without blocking (see "The ground is painted, not textured" in `packages/web/AGENTS.md`).

A new dreamer wears nothing and is drawn in their people's base clothes, about a tenth of the vertices of one wearing a set piece in every armor and jewelry slot. Before timing a cost that grows with a body's vertices, such as skinning, a bounding volume, or a bake, give the dreamer you measure with a role and a tier-3 set piece of that role's line worn in each of those slots, by the role block and the set-piece SQL in "Give a character a role, a level, talents, or pools" (an `equipped_slot` row per slot, in place of the example's `bag_place`). Timed in base clothes, the cost reads about ten times too low.

Draw calls in play swing by tens between one `frameStats()` window and the next at the same spot, as nightmares wander across the edge of the view or of where their shadows could reach it (see "What a render leaves out" in `packages/web/AGENTS.md`). A nightmare is drawn as its model's meshes, about ten a pass, where a dressed dreamer is one. To weigh a change to them, rank the options first in a staged scene ("Render a staged scene without a server"), which holds still. Read its count from its own renderer's `renderer.info.render.calls` after each `render`, the shadow passes included, since `frameStats()` reads the page's renderer instead. A staged renderer resets that count at every `render`, so it drops the capture render `drawSunSnapshots` makes before the world's, and with it every static caster's shadow, which the world's render does not draw. To count the capture, set `renderer.info.autoReset = false` and call `renderer.info.reset()` once a frame, as the game's renderer does. It draws the sectors it is given rather than the player's sector and those touching it, and no portraits, so its counts differ from play's. Then take the absolute figures in play, alternating the variants several times at each spot with a fresh `frameStats()` window, about five seconds, for each.

`frameStats()` does not say which call made a slow frame. To find it, wrap the calls under suspicion in the page. Import each module by the URL the page loaded, as the bubble recipe does, and replace the prototype methods in question (such as `GameplayPredictor.prototype.runTick`, `ClientWorld.prototype.follow` and `addSector`, `WorldScene.prototype.addSector` and `removeSector`) with wrappers that push `{label, ms, end}` from `performance.now()` onto a `window` array. In the game's scene a crossing's placements are built and its left sectors disposed inside `WorldScene.prototype.tick`, in `buildInReach` and `workSectors`, not in `addSector` and `removeSector`, so wrap those two to time them. These calls nest, so each time includes the wrapped calls inside it. Wrap `FrameStats.prototype.record` from `/src/ui/frameStats.ts` the same way to log each frame's `parts` with its end time, and assign each call to the first frame that ends after it. A call made between frames, as a message handler's is, lands in the next frame's window although it is outside that frame's script. The page's `performance.now()` steps 0.1 ms, so a call far shorter than that, such as one `buildPlacement`, reads 0: sum its times over the frame, or time the call that loops over it. three's `WebGLRenderer` assigns `render`, `compile`, and many other methods in its constructor, so a wrap on `THREE.WebGLRenderer.prototype.render` never runs; wrap the captured shell's `renderer.render` on the instance, which also logs each portrait render and each sun capture's as an entry of its own.

To see what a slow `world` part spends inside `renderer.render`, wrap methods of `WebGL2RenderingContext.prototype` the same way: the draws (`drawElements`, `drawElementsInstanced`, `drawArrays`, `drawArraysInstanced`), the uploads (`texStorage2D`, `texSubImage2D`, `texImage2D`, `texSubImage3D`, `bufferData`), and the compiles' wait. `compileShader` and `linkProgram` return at once, and three waits for a link in `getProgramParameter` and `getShaderParameter`, so time those. The counts cover the whole frame, the portraits' renders and a sun capture's included. Wrap the captured shell's `renderer.shadowMap.render` for the shadow passes. The world's draws the moving casters, and on a frame that captures, the capture's comes before it. A reload removes every wrapper.
