**Stage bodies without a fight.** A check of how the client draws several bodies at once, such as names, Health bars, the frames, portraits, or a fall, needs them to hold still, which a live fight never does. Put bodies in the running client that the server knows nothing of. Capture the shell as "Frame time" does and keep it on `window` (`window.__shell`), then send it frames through `shell.controller.dispatch`, the entry the socket's decoded frames take, so the session, the scene, and `entities()` take each as a real body, with its model, gear, and portrait:

```js
(window.__staged ??= (() => {
  const { controller } = window.__shell;
  const me = window.somnio.player();
  // Meters from the player as the screen shows them: to the right, and down toward the camera.
  const at = (right, down) => ({ x: me.x + right * 0.819 + down * 0.574, z: me.z - right * 0.574 + down * 0.819 });
  const place = (payload) => controller.dispatch({ tag: 'entity', payload: { radius: 0.3, facing: 35, gait: 'walk', condition: 'hale', ...payload } });
  place({
    id: '00000000-0000-7000-8000-000000000001', kind: 'player', name: 'Mira', people: 'sopors', level: 6, condition: 'wounded',
    outfit: [{ slot: 'mainHand', baseId: 'sword', tier: 2 }, { slot: 'chest', baseId: 'tunic', tier: 2 }], ...at(-2, 1.5),
  });
  place({ id: 'monster:901', kind: 'monster', name: 'Wolf', characterModelId: 'wolf', level: 9, condition: 'grazed', ...at(1.5, 1.5) });
  place({ id: 'monster:902', kind: 'monster', name: 'Ghost', characterModelId: 'ghost', level: 11, condition: 'hurt', rank: 'elite', trait: 'stony', ...at(3.5, 0.5) });
  return true;
})())
```

Take a nightmare's `name` and `characterModelId` from its kind's entry in `MONSTER_KINDS` (`packages/core/src/monsterKinds.ts`), and a dreamer's `outfit` in slot order, `[]` for base clothes. Give every body an id no real one has: a UUID for a dreamer, `monster:<n>` with a high number for a nightmare. The same id again changes that body in place. To run the script again, after an edit or a door, clear `window.__staged` first. A body stands wherever it is put, inside a prop too, so stage with the player in the open. Before a screenshot, wait for `window.__shell.scene.isSettled()`, so the models are in and dressed, and move the mouse off the HUD, where the last click left it showing a tip.

More frames, each `{ tag, payload }`, change what stands there:

- `condition`, `{ entityId, condition }`: a band of Health, or `'fallen'`. With the player's own id it lays the player down with all a fall shows but their pools, which follow `energy` frames, and `'hale'` stands them up again.
- `vitals`, `{ entityId, health }`: the target's exact share, 0 to 1, once `window.__shell.session.select(entityId)` has made that body the target. Its bar then follows `vitals` rather than the band of a `condition`, until the target changes.
- `effects`, `{ entityId, effects: [{ effectId, seconds }] }`, and `outfit`, `{ entityId, outfit }`.
- `serverSay`, `{ entityId, name, x, z, text, kind: 'say', clarity: 1 }`: a bubble over the speaker.
- `leave`, `{ entityId, leftGame: false }`: takes the body away. A door or a reload clears them all.

Move a mouse to `screenPoint(id)` to point at one. The server knows none of them, so slot 1 and abilities do nothing to them, and no walk of theirs or strike comes: play those from "Render a staged scene without a server". Stage in a sector with no nightmares, such as Edaria Square, where no real one walks into the picture.
