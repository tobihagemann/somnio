**Memor's chain.** Memor, the priest (`npc:Graveyard/memor`), stands beside the church at `(-51.88, 18)` in the outdoor space, west of the relocation point on the Graveyard's road, past the arched gate. He gives three quests, each once the one before it is turned in, and takes each back: "Restless Graves" (`'restless-graves'`, drive off 4 Skeletons in the Graveyard; 60 coins), "Cracked Skulls" (`'cracked-skulls'`, gather 3 Cracked Skulls from Skeleton Warriors; 90 coins), and "Into the Crypt" (`'into-the-crypt'`, drive off the Necromancer and bring back its Sigil; 250 coins and a third-tier item: for a dreamer with a role, an epic piece of that role's set, which its reward line calls "a piece of your role's set"). Each also gives its experience (`questExperience`), which its reward line names (`.quest-reward`, whose `aria-label` reads "Reward: 60c, 345 experience"). Take and turn in each at his panel as in Libus's errand. A Skeleton driven off elsewhere, such as in the crypt, does not count toward the first.

A trophy drops only for a dreamer holding a quest that still gathers it, as a drop of their own beside the nightmare's gear: `loot()` lists it as `{ kind: 'trophy', monsterKind: 'skeleton-warrior' }` lying as its cracked-skull model with its name ("Cracked Skull") drawn in common white under it, so press its `label` or its `model`. Picking it up never needs room in the bag and leaves `inventory()` as it was; the chat says "Cracked Skull picked up." and the quest's `progress` rises by one.

To start further along the chain, mark the quests before it turned in, with the sessions closed and the checkpoint waited for as in the role recipe. This replaces the character's whole quest log:

```bash
docker exec -i somnio-pg psql -U postgres -d somnio -v ON_ERROR_STOP=1 <<'SQL'
BEGIN;
DELETE FROM character_quests WHERE character_id=(SELECT id FROM characters WHERE name='<character>');
INSERT INTO character_quests (character_id, quest_id, state, place)
  SELECT id, q, 'done', p FROM characters, (VALUES ('restless-graves', 0), ('cracked-skulls', 1)) AS v(q, p) WHERE name='<character>';
COMMIT;
SQL
```

A held quest's row is `state='active'` with `progress` a JSON array of a count per objective (`'[2]'`), and `place` orders each state's rows from 0. A row the server cannot read refuses the join, and Your Dreamers says "Could not enter the world. Try again."
