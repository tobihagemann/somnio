**Frame time.** Check a change against the frame budget in `packages/web/AGENTS.md` ("Frame budget"). Check the load first (`uptime`): simulators or a build running beside the browser make every part of the frame about 2.5 times slower, so compare only figures taken in one sitting. Read the script's share with `frameStats()` after standing about five seconds in the scene, since its window starts with the page load's frames. Read `drawCallsMax` from a steady window too. The first frame after a gap of 4 s or more (a hidden tab, a stall) captures a whole sun snapshot, so a window that holds one reads it inflated. For the GPU, `gl.finish()` returns before the GPU does on ANGLE Metal, and `EXT_disjoint_timer_query_webgl2` overstates. Instead, capture the shell once and time short bursts of renders with a rest before each, every burst closed by a one-pixel `readPixels`, which waits for the GPU. Long bursts back to back overstate, because the GPU slows under them:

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
    for (let i = 0; i < 20; i++) r.render(s.scene, s.camera);
    sync();
    return (performance.now() - t) / 20;
  };
  const runs = [];
  for (let i = 0; i < 7; i++) {
    await new Promise((rested) => setTimeout(rested, 1000));
    runs.push(burst());
  }
  runs.sort((a, b) => a - b);
  return runs[3].toFixed(2) + ' ms a frame';
})()
```

The bursts time a frame that captures no sun snapshot, as most frames do. A frame that does capture adds a render of its own before the world's, one shadow pass of a quarter of the static casters. To time that, run `s.markStaticShadowsDirty(); s.drawSunSnapshots(r);` before each render of a burst. That times the usual split capture. A whole capture draws every static caster in one pass instead. A reveal takes two such passes. While the sun follows a fast clock, it takes one on each frame its snapshot is stale, as each frame its direction moves, and none while it stands still, as at night.

A contact map is loading work of the same kind, drawn in frames of its own (see "What stands on the ground darkens it" in `packages/web/AGENTS.md`). To time one, run `s.markContactsDue('<sector>'); s.drawContacts(r);` before each render of a burst, right after a `drawSunSnapshots` that had nothing to capture, since `drawContacts` draws nothing in a frame that captured. Marking a sector also marks those touching it, and each call draws the one due nearest the camera, so stand in the sector you time.

The hour changes what a frame costs. Outdoors by day the dearest is one halfway between two sun snapshots, since both suns burn there, while on a snapshot one burns alone. Snapshots stand 96 world seconds apart (`SUN_SHADOW.snapshotSeconds`), and noon falls on one, so stage noon and noon plus 48 seconds, and judge by the dearer. The scene's clock runs on in real time after `setClock`, past the halfway point while the scene settles, so hold it with a fixed `wallNow` in the `WorldScene` constructor and check that both suns burn at half before timing. After dark, time a town with its lamps lit.

To weigh a scene change, toggle it between bursts in the same `eval`, A, B, A, B, rather than across reloads. The version without the change is the reference: judge by the difference to it, since the absolute figure drifts with the machine's load and heat. To catch a program compiled at first sight, read `frameStats().programs` before and after walking somewhere new. Wait for `modelsLoading()` to read `false` first, since each model compiles as it loads, and the loading itself is in every frame until then. A rise means something `WorldScene.prewarm` should have compiled, except a ground's: each set of floor materials a field carries compiles a program of its own as its sector arrives, without blocking (see "The ground is painted, not textured" in `packages/web/AGENTS.md`).

To weigh a change too wide to toggle, such as a branch against its base, draw both versions of the scene in one page, so they share the load and the heat:

- **Two checkouts, two Vites.** With the sandbox disabled, add a detached `git worktree` of the base outside the repository. Copy `node_modules` and `packages/web/node_modules` into it with `cp -Rc`, which clones them at once and takes no space. Where the base's `package-lock.json` differs, run `npm ci --ignore-scripts` there instead. Give each checkout a scratch Vite config that spreads its own `packages/web/vite.config.ts` and sets `root`, a `cacheDir` of its own, and `server: { ...base.server, hmr: false, watch: null, cors: true, fs: { strict: false } }`. Start each from its own `packages/web` on a port of its own, as Step 2 starts a second Vite. Without `hmr: false` and `watch: null`, an edit reloads the page and wipes what was staged. With them, Vite goes on serving the code it first read, so restart it and stage again after an edit you mean to time.
- **One page.** Set the viewport to the frame budget's size with `agent-browser set viewport 1440 900 2`. Open a page of the branch's server that starts no game, such as `/assets/Models/manifest.json`. Both scenes then load their models from that server's pack. In a script run by `eval --stdin`, stage a scene from each origin ("Render a staged scene without a server"), skipping that recipe's wait for the loading notice, which never ends on this page. Import each origin's `worldScene.ts`, `modelAssets.ts`, core, and three by full URL, the last two as named in that origin's own `worldScene.ts` text. Where a version has no `drawCaptures`, call its `drawSunSnapshots`, then its `drawContacts` if it has one.
- **Workers.** A page may not start a worker from another origin. Before staging, replace `window.Worker` with a function that starts a module worker from a `Blob` holding `import '<the worker's full URL>';`.
- **A reference.** Beside the two scenes, build a small renderer of three's own with a fixed scene that costs about 1 ms. Note its cost with the GPU rested, after a few bursts to warm it up. Time a short burst of it before and after each set, and between the variants' bursts. Drop a set whose reference moved by more than 10% or stands that far above its rested cost, rest the GPU about 7 s between sets, and report how many sets were dropped with the figures. When every set drops, check the load and note the rested cost again before another try.
- **Run it unawaited.** Staging and the sets outlast the 25 s an `eval` can await. Start each from an `eval` that returns at once and stores the outcome, or the error's stack, on `window`. Then repeat `agent-browser wait --fn 'window.__result !== undefined && JSON.stringify(window.__result)'` until it prints.

**The first seconds after entering.** Two things spoil what a fresh browser measures there:

- **A locked screen.** Each music track that starts has macOS draw its Now Playing player on the lock screen, which holds up every page's frames for 4 to 5 s, at 10 to 20 frames a second with the main thread idle. `ioreg -n Root -d1 | grep CGSSessionScreenIsLocked` says whether it is locked. Launch the browser with `--args '--disable-features=Translate,HardwareMediaKeyHandling,MediaSessionService'`, and an idle page with one `<audio>` playing keeps 60.
- **A warm shader cache.** A fresh browser profile is not a first visit: macOS keeps the pipelines of every shader any browser has built. To pay for them as a new visitor does, wrap `WebGL2RenderingContext.prototype.shaderSource` in an init script and add to each shader's `main` a branch no pixel takes, with a random number of the run's own in it, such as `if ( gl_FragCoord.x < -1.234567 ) discard;`.

Judge by the gaps between frames as well as by the long tasks: a pipeline is built in the GPU process, so its stall leaves the main thread idle. To see which draw builds one, call `gl.getError()`, which waits for the GPU process, before and after each program's first draw.

Afterwards stop both Vites and, with the sandbox disabled, remove the worktree with `git worktree remove --force`.

A new dreamer wears nothing and is drawn in their people's base clothes, about a tenth of the vertices of one wearing a set piece in every armor and jewelry slot. Before timing a cost that grows with a body's vertices, such as skinning, a bounding volume, or a bake, give the dreamer you measure with a role and a tier-3 set piece of that role's line worn in each of those slots, by the role block and the set-piece SQL in "Give a character a role, a level, talents, or pools" (an `equipped_slot` row per slot, in place of the example's `bag_place`). Timed in base clothes, the cost reads about ten times too low.

Draw calls in play swing by tens between one `frameStats()` window and the next at the same spot, as nightmares wander across the edge of the view or of where their shadows could reach it (see "What a render leaves out" in `packages/web/AGENTS.md`). A nightmare is drawn as its model's meshes, about ten a pass, where a dressed dreamer is one. To weigh a change to them, rank the options first in a staged scene ("Render a staged scene without a server"), which holds still. Read its count from its own renderer's `renderer.info.render.calls` after each `render`, the shadow passes included, since `frameStats()` reads the page's renderer instead. A staged renderer resets that count at every `render`, so it drops the capture render `drawSunSnapshots` makes before the world's, and with it every static caster's shadow, which the world's render does not draw. To count the capture, set `renderer.info.autoReset = false` and call `renderer.info.reset()` once a frame, as the game's renderer does. It draws the sectors it is given rather than the player's sector and those touching it, and no portraits, so its counts differ from play's. Then take the absolute figures in play, alternating the variants several times at each spot with a fresh `frameStats()` window, about five seconds, for each.

`frameStats()` does not say which call made a slow frame. To find it, wrap the calls under suspicion in the page. Import each module by the URL the page loaded, as the bubble recipe does, and replace the prototype methods in question (such as `GameplayPredictor.prototype.runTick`, `ClientWorld.prototype.follow` and `addSector`, `WorldScene.prototype.addSector` and `removeSector`) with wrappers that push `{label, ms, end}` from `performance.now()` onto a `window` array. In the game's scene a crossing's placements are built and its left sectors disposed inside `WorldScene.prototype.tick`, in `buildInReach` and `workSectors`, not in `addSector` and `removeSector`, so wrap those two to time them. These calls nest, so each time includes the wrapped calls inside it. Wrap `FrameStats.prototype.record` from `/src/ui/frameStats.ts` the same way to log each frame's `parts` with its end time, and assign each call to the first frame that ends after it. A call made between frames, as a message handler's is, lands in the next frame's window although it is outside that frame's script. The page's `performance.now()` steps 0.1 ms, so a call far shorter than that, such as one `buildPlacement`, reads 0: sum its times over the frame, or time the call that loops over it. three's `WebGLRenderer` assigns `render`, `compile`, and many other methods in its constructor, so a wrap on `THREE.WebGLRenderer.prototype.render` never runs; wrap the captured shell's `renderer.render` on the instance, which also logs each portrait render, each sun capture's, and the three a contact map takes (its placements, then two blur passes) as entries of their own.

To see what a slow `world` part spends inside `renderer.render`, wrap methods of `WebGL2RenderingContext.prototype` the same way: the draws (`drawElements`, `drawElementsInstanced`, `drawArrays`, `drawArraysInstanced`), the uploads (`texStorage2D`, `texSubImage2D`, `texImage2D`, `texSubImage3D`, `bufferData`), and the compiles' wait. `compileShader` and `linkProgram` return at once, and three waits for a link in `getProgramParameter` and `getShaderParameter`, so time those. The counts cover the whole frame, the portraits' renders, a sun capture's, and a contact map's included. Wrap the captured shell's `renderer.shadowMap.render` for the shadow passes. The world's draws the moving casters, and on a frame that captures, the capture's comes before it. A reload removes every wrapper.
