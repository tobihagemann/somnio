# Take the maps' pictures

The game's maps draw each committed sector as `Web/Maps/<Sector>.webp` of `somnio-assets`. Take a
sector's picture again after any change to what it shows: its file, a model, a floor, the light.
Nothing notices an outdated one. `packages/web/docs/asset-pack.md` says what a picture holds.

1. Bundle the pack (Step 1 of the skill), so every model the sectors place is there. A sector without a
   picture does not stop the bundle script.
2. Start Vite from `packages/web` with the sandbox disabled and the picture route mounted, on a port of
   your own. The variable is both the gate and the folder written to, and the sectors' variable is not
   needed:

   ```bash
   SOMNIO_MAP_PICTURES_DIR=<asset-pack-root>/Web/Maps npx vite --port <port> --strictPort --bypass-lock
   ```

3. Take them. The sectors are this checkout's `packages/core/fixtures/sectors`, not the staging
   directory. An `eval` that awaits longer than about 25 s never returns, so keep the outcome on `window`
   and ask for it until it is no longer `running`:

   ```bash
   agent-browser --session maps open 'http://localhost:<port>/editor.html'
   agent-browser --session maps wait --fn 'window.somnioEditor !== undefined'
   agent-browser --session maps eval 'window.__maps = "running"; window.somnioEditor.takeMapPictures(["EdariaSquare", "EdariaInn"]).then(() => { window.__maps = "done"; }, (error) => { window.__maps = error.message; }); "started"'
   agent-browser --session maps eval 'window.__maps'
   ```

   With no names it takes every sector, in under a minute. The lands touching a land are drawn round it,
   so after a change within a few meters of a border name the land across it too. The page logs one
   `Unexpected token '<'` as it opens, since the route that lists the sectors is not mounted. The
   pictures come out all the same.
4. Read the outcome. Anything but `done` names the sector it stopped at, whose older picture stays, and
   the sectors after it were not taken. "did not settle" means the scene was still changing after three
   minutes, placements without their model mean a pack bundled before the model was added, and
   "did not write it: 404" means the route is not mounted.
5. Look at each new picture. A run can write a few unchanged sectors anew with differences nobody sees,
   so leave those out of the commit.
6. Close the browser session, stop Vite, and bundle the pack once more, so the game shows the new pictures.
