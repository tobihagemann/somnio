**Relocate the character.** The server holds the gameplay session for a few seconds after the page goes away, because the Vite proxy keeps the upstream WebSocket alive. Both the disconnect checkpoint and the periodic 30 s checkpoint write the character row, so a DB `UPDATE` issued too early is silently overwritten, and an immediate re-login fails with "Du bist bereits angemeldet." / "Already logged in." on the login card. When a re-login still fails that way after the wait, restart Vite: its proxy can keep the old upstream socket open. Order matters, and the post-login `sectorName()` read is the success predicate. The Notes' no-sleep rule is suspended here only because no page exists to poll between close and login:

```bash
agent-browser close; sleep 8   # closes only the default session (--session a/b need their own close)
docker exec somnio-pg psql -U postgres -d somnio -c "UPDATE characters SET space='outdoors', position_x=20, position_z=-15 WHERE name='<character>';"
agent-browser open 'http://localhost:17669/'
# log in and play <character>, then: agent-browser eval 'window.somnio.sectorName()'  — expect 'NorthMeadow'; the old sector
# here means the checkpoint won the race; close and repeat. A position inside geometry or outside
# every sector self-heals to the starter spawn in EdariaLibrary with no error, so pick open ground.
```

`space` and `position_x`/`position_z` hold what `spaceId()` and `player()` report: a space id, and meters in that space's coordinates. `(20, -15)` is open ground in the North Meadow, whose origin is `(5.12, -30.72)`. The North Wood north of it, at origin `(5.12, -61.44)`, holds a nightmare spawn area: a player placed inside it, as at `(20, -46)`, is struck and falls within half a minute. That fall plays from its first frame. To see a body come into view already fallen, close the session once the player lies fallen, wait as above, and log in again: the player's own body is placed lying, at its fall's last frame. An interior's positions run from its own north-west corner. Joining outdoors explores the ground round the character for good, which their maps then show. To start them with nothing explored but Edaria, add `seen_ground='{}'` to the `UPDATE`.

With a page still open, Leave Game is quicker: the character's row is written before the list of Your Dreamers arrives, so once a `.dreamer-row` shows, the `UPDATE` lands and the next Play joins there, with no close and no wait.

A character that has never joined has no gameplay session and no checkpoint to race. Write its `space`, `position_x`, and `position_z` before its first Play, and that Play joins it there, with no close and no wait. `space='EdariaShop', position_x=3.2, position_z=2.9` stands before the counter of Mercus, at `(3.2, 1.33)`, within speaking distance.

To test a nightmare's leash or its walk home after giving up, use the North Wood's Wolves, whose spawn area runs over x 14.4 to 26.56 and z -52.96 to -45.6 in the outdoor space. Its Bogey keeps further north, over x 16.12 to 23.12 and z -60.84 to -57.64. A spawn fills one nightmare at a time, the first at its kind's respawn time or after 60 s, whichever comes first, and one more each respawn time after that. So the North Wood's first Wolf stands 50 s after the server starts and all four only after 200 s.

A Wolf's leash is 14 m. Walking home it runs at its chase speed (`chaseMetersPerSecond` in `packages/core/src/monsterKinds.ts`, 3.8 m/s), so it outruns even a running dreamer. To swing at it on its way, give the Fighter Lunge and leap to it. `EdariaArena` is too small to lead a Ghost reliably past its 12 m leash.
