# Furnish a room, place outdoor props, and join town walls

## Design the room

1. **Start from its purpose and its keeper's line.** A keeper who says "Sit by the fire" needs a hearth to sit by. Design from scratch rather than adding to what is there, and resize the room when the purpose needs it. Shrink a room rather than scatter props to fill it.
2. **Dress it by who keeps it.** A room people keep is tidy, with no loose clutter on the floor: a mug or a dropped glove is too small to read from the game's camera. A place nightmares keep may be in disorder.
3. **Work from the outside in.** Line the walls first (shelves, a bar backed against a wall, storage in the corners), then place one or two groups, then check one clear lane from the door to the keeper. Leave nothing stranded in the middle. Fill by what the keeper and the visitors use, never to a count: neither empty nor crammed.
4. **Give every object a real room's reason,** rugs and what hangs on the walls included. Look up how such rooms are arranged before placing by eye.

In a redesign, move only what the request or the room's purpose needs.

## Place the pieces

- **Paths:** leave at least 0.76 m between pieces on any route, so that a dreamer's shield and weapon pass clear of both. A dreamer passes a gap of 0.4 m, so what must stay closed stands closer than that. Then run `sector-goldens.test.ts`, `seat-reach.test.ts`, `unseen-walls.test.ts`, and `splash-reel.test.ts`.
- **Keeper:** centered behind the counter.
- **Seats:** tucked to their table with 0.05–0.1 m between, facing it. Paired armchairs face each other over a low table with 0.76 m between each and the table, since an armchair is entered from its front alone. A bar stool stands about 0.23 m from the counter.
- **Windows:** a room of a wall set picks its own window modules, over low furniture only. In a room with a model of its own (see the audit below) the windows are part of it. A tall piece (over 1 m tall and 0.5 m wide) and a wall-hung one go on solid wall. Prefer the north and west walls for a tall piece: the camera looks in from the south-east, so on the other two it hides what is behind it.
- **Wall-hung pieces:** yaw 0 on the north wall, 90 on the west wall, each offset by half its depth and lifted by `elevation`.
- **Models:** the bed's pillow is at −X. Jars stand on `jar-shelf`.

## Audit the geometry after every change

Do not rely on renders alone. Check, from the sector file and the registry:

- floor pieces overlapping
- what each raised piece stands on, with top heights measured by `glb_surface_report.py` in the asset repo
- wall-hung pieces over a window, over each other, or behind something tall
- pieces that run into each other, or into what the room's own model carries, such as shelves and hanging ornaments. No placement shows those, so run `SOMNIO_REPO=<this checkout> python3 Pipeline/world_joints_check.py <Sector>` in the asset repo, which reads the models themselves. It must find nothing
- tall pieces in front of a window
- the keeper's reach: a flood fill with `canStand` and `isLegalMove` from the door's arrival point and from the spawn to within speaking distance

In a room of the stone, clay, or barn set, the walls are the `modelId`s that include `-room-` and do not end in `-threshold`. Edaria's seven big rooms have a back and a front of their own (`library-back`, `library-front`), and its homes and the houses of spring's outposts one model that ends in `-room` (`red-house-room`). The hive, cave, nave, hold, and hut rooms have walls of their own (`wax-wall*`, `cave-wall-*`, `nave-wall*`, `hold-wall*`, `hut-*`). Never go by an id's prefix: `wall-torch` is no wall.

For a second opinion, give a reviewer the renders and a dump of the placements. Ask whether each item serves the room's purpose, whether every item can be walked to, whether groups are right and paths clear, and whether anything is lonely, crowded, or nearly touching. Say up front that seats tuck to their tables.

## Turn an outdoor prop for a reason

Every prop with a front needs a rotation one sentence can justify. Name first what it serves (a crossing, a door's step, a stretch of street) and turn it toward that. Then check it against the wall behind it, the way people pass, its neighbors, and the fixed camera. Show the placement with that sentence for each piece.

## Join town walls

- `town-wall-a`, `town-wall-b`, and `town-wall-ivy` are 5.12 m long and 1.8 m tall and block 0.6 m of depth.
- `town-wall-corner` is a tower 2.5 m tall with the first 1.24 m of both walls that meet in it. Its middle stands where the lines of the two walls cross. At yaw 0 its walls run north and west, which fits the south-east corner. The north-east corner takes yaw 90, the north-west 180, and the south-west 270.
- A placement's `x` and `z` are the middle of a model's outline, not of its wall. `built` in the asset repo's `Pipeline/town_registry.json` gives how far east and south of them the middle of the wall or the tower lies at yaw 0, and that turns with the yaw.
- Let a wall meet another only in a corner piece or a flush butt. Plan each run so that the span between joints is a multiple of the straight's length. Two straights overlapped in mid-run, or a run through a wall across it, read as broken masonry.
- A gate is a piece of its own, one for each side of the town (`town-gate-north`, `town-gate-south`, `town-gate-east`, `town-gate-west`), and a straight meets it on either side.
