**Tune a reel framing.** Editing a shot in `packages/web/src/splash/reel.ts` and rerunning `splash-reel.test.ts` answers only pass or fail. Sweep the values in a throwaway test instead:

- Keep the probe outside the checkout, copy it to `packages/web/test/zz-probe.test.ts` for each run, since the web project collects tests only there, and delete it afterwards.
- Copy the reel test's setup and helpers, everything above its `describe`, and apply its checks: each figure `onScreen` and not `covered`, and for an outdoor shot no void.
- Stage `SPLASH_REEL` again with one shot's camera or one actor's path overridden.
- Sweep the camera's side, scale, `drop`, and `span`, or candidate end points that pass `canStand` and `isLegalMove`. Keep a nightmare's start within its `spawnArea`.
- Report each candidate's worst top and bottom margin as a share of the height, and take the most balanced.
- Print by throwing an `Error` with the joined lines, since a passing test's console output is hidden.

`drop` 0 puts the subject's feet at the middle of the screen. A window 900 px wide leaves 230 px beside the 440 px card, about 3.4 m of ground at scale 5 when it is 675 px high. A pair standing wider than that needs a larger `span`, which pulls the camera back only above that figure, or another stopping point. Pulling back shows the land's edge sooner, so check the void again with it. Under 620 px the subject stands under the card, so look at 500 by 900 as well as at the wide windows.

An outdoor path that moves takes three more steps in the same change:

- Move its line in `SPLASH_KEEP_OUTS` (`packages/core/scripts/compose/rules.ts`), or a tree may stand in it.
- Compose the lands again (`node packages/core/scripts/compose/main.ts`). A path inside the town changes no file, one in the North Wood moves its trees.
- Take the maps' pictures of the lands that changed (the `/somnio-editor` skill's recipe).

To look at one shot in motion without waiting for it, take hold of the page's own director: import `/src/splash/director.ts` in an init script, wrap `SplashDirector.prototype.update` so it keeps `this`, and call its `stage(index)` with `dip` at 1 and `dipPhase` at `'falling'`. Set its `space` to `undefined` first when the shot belongs to another run of the same space, or its lands stay undrawn. For evenly spaced frames, replace `performance.now` and `requestAnimationFrame` in the same script with a clock you step yourself, but let real time pass while `settling` is set, since the workers paint the ground meanwhile.
