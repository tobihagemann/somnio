**Give a character a role, a level, talents, or pools.** Write under the same rule as relocating: close both players' sessions (and stop any bot) and wait for the checkpoint first, or it overwrites the row. Several statements go in one heredoc, and `docker exec` needs `-i` for it: without `-i` the heredoc never reaches psql, which prints nothing and applies nothing. This makes `<healer>` a level-3 Healer with `touch` at rank 2 and `drawing-back` at rank 1 (a raise needs Drawing Back, which needs Touch 2) and the Moonstone in the off hand, in place of whatever it held, which slot 1 needs to mend or raise. It also lays `<dreamer>` down fallen (a partial `health_current`, such as 40, gives a mend something to do instead). The upserts and the replaced off hand make the block safe to run again:

```bash
docker exec -i somnio-pg psql -U postgres -d somnio -v ON_ERROR_STOP=1 <<'SQL'
BEGIN;
UPDATE characters SET role='healer', level=3, experience=0 WHERE name='<healer>';
INSERT INTO character_talents (character_id, talent_id, rank)
  SELECT id, t, r FROM characters, (VALUES ('touch', 2), ('drawing-back', 1)) AS v(t, r) WHERE name='<healer>'
  ON CONFLICT (character_id, talent_id) DO UPDATE SET rank = EXCLUDED.rank;
DELETE FROM items WHERE character_id=(SELECT id FROM characters WHERE name='<healer>') AND equipped_slot='offHand';
INSERT INTO items (id, character_id, base_id, tier, rarity, affixes, required_level, equipped_slot)
  SELECT gen_random_uuid(), id, 'moonstone', 1, 'common', '[]', 1, 'offHand' FROM characters WHERE name='<healer>';
UPDATE characters SET health_current=0 WHERE name='<dreamer>';
COMMIT;
SQL
```

After logging in, `window.somnio.progression()` on the healer reads `{ level: 3, experience: 0, role: 'healer', talents: [...] }` with both talents, and `window.somnio.energy().healthCurrent` on the dreamer reads `0`. Anything else means a checkpoint won the race, so close and repeat. A raised dreamer stands again, and one who wakes is also moved to the inn, so a retry re-runs the block, plus the relocation recipe after a wake.

A level gives `roleTreePoints(level)` points for the role's tree (one a level from 2 to 9, then one each odd level), and the role's first talent's rank 1 (Strike, Touch, or Ward) costs none. The load takes whatever the rows hold, so stage a level whose points cover the ranks past that free one, or the dreamer reads as having spent more than they have. A level stays a whole number from 1 to 30 and `experience` at least 0, or the join fails. A talent's rank must be at least 1 (`character_talents_rank_check`), and one past its talent's last rank loads at its last. With points left over, `spendTalent {talentId}` spends one outside a fight, and a master of the role resets the tree with `resetTalents {carrierId}` (its panel's Reset talents, shown once a point is spent, for 50 coins a level, so give a new character `coins` first), each answered by a new `progression()`. A talent spent in play that teaches an ability takes the bar's first empty place, while one staged in SQL takes none, so stage its `character_bars` row with it (see "Use an ability"). `setBar {places}`, five places each `{abilityId?}`, puts the bar whole outside a fight, and from level 10 `chooseSpec {carrierId, spec}` at the role's master takes a path.

The table refuses a `health_current` above the stored `health_max` (`characters_health_check`), and `health_max` grows only once the server has stored the raised maximum. So after granting `toughening` ranks, log the character in once and wait for the checkpoint before writing a `health_current` above the old `health_max`. Under `ON_ERROR_STOP=1` the refused statement rolls the whole block back.

A set piece goes in the same block as an `items` row with `rarity='epic'`, `line` its role, and `tier` one of `SET_TIERS` (1, 2, or 3). The table refuses a `line` without `epic` and an `epic` without a `line` (`items_line_epic_check`), and a line at any other tier, or on a base that is not armor or jewelry, fails the join, since the item repository refuses to load it. Each row of a character's is worn or carried, not both, and holds no `account_id` and no `chest_place`, which an item in the account's chest has instead (`items_owner_place_check`): give a carried piece its `bag_place` (0 to 23), and a worn one the `equipped_slot` its base is worn in (`cap` in `head`, `shoulders` in `shoulders`, `tunic` in `chest`, ...), since a piece in a slot its base does not fit fails the join too. Delete what holds that place or slot first, as the block does for the off hand, so the block stays safe to run again. Every row needs its `required_level`, 1 to 30 (`items_required_level_check`). Give it a level the character has reached: one above it cannot be put on, and worn it adds nothing. This puts a Healer's cap, "Linen Wimple", in the bag's sixth place:

```sql
DELETE FROM items WHERE character_id=(SELECT id FROM characters WHERE name='<healer>') AND bag_place=5;
INSERT INTO items (id, character_id, base_id, tier, rarity, affixes, required_level, bag_place, line)
  SELECT gen_random_uuid(), id, 'cap', 3, 'epic', '[]', 1, 5, 'healer' FROM characters WHERE name='<healer>';
```

Sold to a trader, a set piece shows on his Buy back tab with its set.

`wear` (0 to 100, whole at 0) stages a worn piece, marked from 70 on and adding nothing at 100, `count` (1 to 20) a stack of `fireworks`, and `characters.coins` the purse.
