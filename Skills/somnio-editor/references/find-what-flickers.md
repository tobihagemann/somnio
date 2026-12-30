# Find what flickers

`findFlicker` covers a committed sector with views at the game's own zoom, without its grass, and draws
each of them again and again in the game's renderer. Between two pictures the camera moves by whole
pixels, or by part of one, and the sun steps on. A steady picture stays the same but for its place, so
whatever jumps is a find. Run it after a change to a shader, to the light or its shadows, or to what a
sector shows. Two faces in one plane are found faster, over the whole world in a minute, by
`Pipeline/world_planes_check.py` of `somnio-assets`, which reads the models and the sectors without a
renderer.

1. Bundle the pack (Step 1 of the skill) and start Vite from `packages/web` on a port of your own, with the
   sandbox disabled: `npx vite --port <port> --strictPort --bypass-lock`. A room takes some seconds, a land
   one to two minutes, so name the sectors. For the whole world, reopen the browser after every few
   sectors, since a page that has looked at forty stops answering. An `eval` that awaits longer than about
   25 s never returns, so keep the finds on `window` and ask for `window.__state` until it is no longer
   `running`. Anything but `done` is the error it stopped with, and the finds until then stand.

   ```bash
   agent-browser --session flicker open 'http://localhost:<port>/editor.html'
   agent-browser --session flicker wait --fn 'window.somnioEditor !== undefined'
   agent-browser --session flicker eval 'window.__finds = []; window.__state = "running"; window.somnioEditor.findFlicker((found) => window.__finds.push(found), ["EdariaLibrary"]).then(() => { window.__state = "done"; }, (error) => { window.__state = error.message; }); "started"'
   agent-browser --session flicker eval 'window.__state'
   agent-browser --session flicker eval 'JSON.stringify(window.__finds.map(({ picture, ...found }) => found))'
   ```

2. Read each find. `kind` says what makes it flicker:
   - `depth`: two faces at one distance from the camera. It is a fault of a model or a placement. `faces`
     names what lies there, with how many millimeters each lies behind the first.
   - `part`: something thinner than a pixel, drawn in one place and not in the next. A seam of a floor or a
     gap between two boards breaks into dots that crawl along it as the camera follows the player. Draw it
     a pixel wide (13 mm across the screen in a window 1,080 pixels high, which seen from 45 degrees is
     20 mm measured along the ground) and as much paler, as the seams of `groundPlanks` are. This check's
     own pixel is 15.6 mm, so a faint rest of such a seam may still be told. Single petals, stalks, and stitches are not told, since
     each marks only a few pixels. Some that may stay are told as well: a window's bar that stands upright
     on the screen, the motes in a shaft of light, the eyes on a Lantern Moth's wings, a gilded rim.
   - `sun`: a face that shadows itself in stripes as the sun steps on (see "No sunlit face shadows itself" in
     `packages/web/docs/light-and-shadows.md`). The shadows of leaves and edges that pass are not told.
3. Look at `picture`, a PNG as a data URL: the place enlarged, and beside it the same with what jumps in
   red. Write it to a file and read that:

   ```bash
   agent-browser --session flicker eval 'window.__finds[0].picture' | sed 's/.*base64,//; s/"$//' | base64 -d > "$TMPDIR/find-0.png"
   ```

4. Mend it. After a change to a model, bundle the pack again and restart Vite, since the page draws the
   bundled copy. A placement is mended in `packages/core/fixtures/sectors`, not in the staging directory.
   Then reload the page and run it over the same sector again.
