**Use an ability.** The belt's slots after slot 1 hold the five places of the bar in use (`character_bars`, the dreamer's own bar `own` until they take a path), and only an ability on a place can be used. A talent staged in SQL puts nothing on the bar, so stage the bar with it: this gives a Fighter the whole kit with Cleave on 2, Challenge on 3, Brace on 4, Lunge on 5, and Rally on 6. Follow "Give a character a role, a level, talents, or pools", with these statements in its heredoc in place of the Healer and fallen-dreamer ones. The eight points past Strike's free rank are level 9's. Every Fighter ability needs the main hand empty or holding a weapon, as Attack does.

```sql
UPDATE characters SET role='fighter', level=9, experience=0 WHERE name='<fighter>';
INSERT INTO character_talents (character_id, talent_id, rank)
  SELECT id, t, r FROM characters, (VALUES ('strike', 2), ('guard', 1), ('balance-recovery', 1), ('cleave', 1), ('challenge', 1), ('brace', 1), ('lunge', 1), ('rally', 1)) AS v(t, r) WHERE name='<fighter>'
  ON CONFLICT (character_id, talent_id) DO UPDATE SET rank = EXCLUDED.rank;
DELETE FROM character_bars WHERE character_id=(SELECT id FROM characters WHERE name='<fighter>') AND bar_key='own';
INSERT INTO character_bars (character_id, bar_key, place, ability_id)
  SELECT id, 'own', p, a FROM characters, (VALUES (0, 'cleave'), (1, 'challenge'), (2, 'brace'), (3, 'lunge'), (4, 'rally')) AS v(p, a) WHERE name='<fighter>';
```

Use one with a `Digit2`–`Digit6` keydown on `window`, under the same conditions as `Digit1`, or a click on its slot: a `.hud-slot--ability` button on a mouse's belt, named by its localized `aria-label` (a fresh `snapshot -i` finds it), or a `.hud-orb--ability` on the thumb's arc on a phone layout. A slot is a disabled button while its ability is not `usable` or `cooldownSeconds` is above 0, so a click on it then does nothing, but for one short of Spirit, which stays pressable and says "Not enough Spirit" over the player's head. The client sends `useAbility` only when the rule allows it. After one, it sends no other until the server's `cooldowns` answer arrives, or for 1 s, so two keydowns in one `eval` send one use. Wait about a second between uses. Each use plays the ability's clip on the user, which only a screenshot shows.

```bash
agent-browser eval --stdin <<'JS'
(async () => {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  const self = window.somnio.entities().find((e) => e.kind === 'player').id
  const before = window.somnio.abilities()
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Digit4', key: '4' }))   // Brace, in the whole kit's order
  await sleep(300)
  return { before, after: window.somnio.abilities(), effects: window.somnio.effects(self), gait: window.somnio.player().gait }
})()
JS
```

Brace (`braced` in `effects(self)`, about 4 s at rank 1) halves the harm the player takes and holds them to a jog: with Walk off, `player().gait` reads `'jog'` on a walk. Every ability costs Spirit, so watch `energy().spiritCurrent`. Rally gives Balance back to every standing dreamer within 12 m, the player included, and puts `rallied` on each, whose swings cost no Balance for 4 s, so drain some first and watch `energy().balanceCurrent`. Cleave swings at every nightmare within touch that the swing arc meets, each swing a `blow`. The arc follows facing, so target one among them first with the facing held, as for slot 1. Challenge puts `challenged` on every nightmare within 5 m beyond contact, and they turn on the player; target one to read it in `effects(id)`. Lunge needs a targeted nightmare within 6 m beyond contact and no wall between the player and where the leap would land. Across a wall, the slot is grayed out, and its tip's `.hud-tip__warning` reads "A wall is in the way." The leap starts only once the server's `ability` frame for the player arrives, a round trip after the press. While it carries the player, `walk()` reads `{ kind: 'leap', end }`.

The frames show the same effects as a row (`.hud-effects`): a picture per effect with its whole seconds left, and an `aria-label` such as "Braced, 4 s left". Effects and cooldowns go through a door, so `abilities()` and `effects(self)` read on in the next space.
