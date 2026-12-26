**Tune a reel framing.** Editing a shot in `packages/web/src/splash/reel.ts` and rerunning `splash-reel.test.ts` answers only pass or fail. Sweep the values in a throwaway test instead:

- Keep the probe outside the checkout, copy it to `packages/web/test/zz-probe.test.ts` for each run, since the web project collects tests only there, and delete it afterwards.
- Copy the reel test's setup and helpers, everything above its `describe`, and apply its checks: each figure `onScreen` and not `covered`, and for an outdoor shot no void.
- Stage `SPLASH_REEL` again with one shot's camera or one actor's path overridden.
- Sweep the camera's side, scale, `drop`, and `span`, or candidate end points that pass `canStand` and `isLegalMove`. Keep a nightmare's start within its `spawnArea`.
- Report each candidate's worst top and bottom margin as a share of the height, and take the most balanced.
- Print by throwing an `Error` with the joined lines, since a passing test's console output is hidden.

`drop` 0 puts the subject's feet at the middle of the screen. A window 900 px wide leaves 230 px beside the 440 px card, about 3.4 m of ground at scale 5 when it is 675 px high. A pair standing wider than that needs a larger `span`, which pulls the camera back only above that figure, or another stopping point.
