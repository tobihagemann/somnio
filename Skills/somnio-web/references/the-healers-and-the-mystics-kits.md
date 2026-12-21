**The Healer's and the Mystic's kits.** A Healer with the whole kit has Deep Mend on 2, Renewal on 3, Radiance on 4, and Calm on 5, and every one needs the Moonstone in the off hand. A Mystic's has Ward on 2, Weaken on 3, Bind on 4, Dream-Bolt on 5, and Veil on 6, and every one needs a focus (a wand or a skull staff) in the off hand. Give either kit with the role recipe's heredoc, keeping its Moonstone statements for a Healer and putting `'wand'` in place of `'moonstone'` in them for a Mystic:

```sql
UPDATE characters SET role='healer', level=8, experience=0 WHERE name='<healer>';
INSERT INTO character_talents (character_id, talent_id, rank)
  SELECT id, t, r FROM characters, (VALUES ('touch', 2), ('depth', 1), ('drawing-back', 1), ('deep-mend', 1), ('renewal', 1), ('radiance', 1), ('calm', 1)) AS v(t, r) WHERE name='<healer>'
  ON CONFLICT (character_id, talent_id) DO UPDATE SET rank = EXCLUDED.rank;
UPDATE characters SET role='mystic', level=6, experience=0 WHERE name='<mystic>';
INSERT INTO character_talents (character_id, talent_id, rank)
  SELECT id, t, r FROM characters, (VALUES ('ward', 1), ('weaken', 1), ('bind', 1), ('dream-bolt', 1), ('veil', 1), ('sense-the-fallen', 1)) AS v(t, r) WHERE name='<mystic>'
  ON CONFLICT (character_id, talent_id) DO UPDATE SET rank = EXCLUDED.rank;
DELETE FROM character_bars WHERE character_id IN (SELECT id FROM characters WHERE name IN ('<healer>', '<mystic>')) AND bar_key='own';
INSERT INTO character_bars (character_id, bar_key, place, ability_id)
  SELECT id, 'own', p, a FROM characters, (VALUES (0, 'deep-mend'), (1, 'renewal'), (2, 'radiance'), (3, 'calm'), (4, NULL)) AS v(p, a) WHERE name='<healer>';
INSERT INTO character_bars (character_id, bar_key, place, ability_id)
  SELECT id, 'own', p, a FROM characters, (VALUES (0, 'ward'), (1, 'weaken'), (2, 'bind'), (3, 'dream-bolt'), (4, 'veil')) AS v(p, a) WHERE name='<mystic>';
```

Deep Mend, Renewal, and Ward land on the targeted dreamer within reach (5 m beyond contact, 6 m for Ward), or on the player with a nightmare or nothing targeted; at a fallen dreamer, or one too far off, the slot is grayed out. Radiance heals and Veil hides every standing dreamer within 5 m, the player included. Weaken, Bind, and Dream-Bolt need a targeted nightmare in reach (6 m beyond contact, 8 m for Dream-Bolt). Read their effects with `effects(id)`: `renewing`, `calmed`, `warded`, `veiled` on dreamers, `weakened` and `bound` on the targeted nightmare. A bound nightmare stays put in `entities()` but still strikes whoever stands in its reach. A Dream-Bolt sends no `blow`, so watch `vitals(id)` fall. A Ward takes the harm of the next blows in the player's place, up to 12 harm at rank 1, so a warded player's `energy().healthCurrent` holds until it is spent and `warded` leaves `effects(self)`; the blow that spends it lands only what the ward could not take.

Deep Mend is a channel of 1.5 s at rank 1. `channel(self)` reads `{ abilityId: 'deep-mend', seconds }` while it runs, and a named bar with the seconds left drains above the belt (`.hud-cast--channel`, `aria-label` "Channeling Deep Mend"), while another dreamer's channel still drains under the target frame when they are the target (`.hud-unit--target .hud-timed`). The walk under way, a held press's steer included, waits with the player standing and goes on once `channel(self)` reads `undefined` again (or after 1 s with no answer); `walk()` keeps reading it meanwhile. A new press on the ground ends it, and the step it makes breaks the channel; a turn of the cursor does not. Slot 1 stays on through the channel and holds its mends until it lands:

```bash
agent-browser eval --stdin <<'JS'
(async () => {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  const self = window.somnio.player()
  const target = window.somnio.target()   // a dreamer in reach, or none for the Healer themselves
  const before = target === undefined ? window.somnio.energy().healthCurrent : window.somnio.vitals(target)
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Digit2', key: '2' }))
  await sleep(400)
  const during = window.somnio.channel(window.somnio.entities().find((e) => e.name === self.name).id)
  await sleep(1600)
  const after = target === undefined ? window.somnio.energy().healthCurrent : window.somnio.vitals(target)
  const moved = Math.hypot(window.somnio.player().x - self.x, window.somnio.player().z - self.z)
  return { during, before, after, moved }
})()
JS
```

`during` must read the channel and `moved` stay 0; `after` above `before` shows it landed, given someone short of health. To see it break, tap the ground during the channel: `channel(self)` reads `undefined` at once and nothing is healed.
