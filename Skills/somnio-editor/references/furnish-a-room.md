# Furnish a room, place outdoor props, and join town walls

## Design the room

1. **Start from its purpose and its keeper's line.** A keeper who says "Sit by the fire" needs a hearth to sit by. Design from scratch rather than adding to what is there, and resize the room when the purpose needs it. Shrink a room rather than scatter props to fill it.
2. **Dress it by who keeps it.** A room people keep is tidy, with no loose clutter on the floor: a mug or a dropped glove is too small to read from the game's camera. A place nightmares keep may be in disorder.
3. **Work from the outside in.** Line the walls first (shelves, a bar backed against a wall, storage in the corners), then place one or two groups, then check one clear lane from the door to the keeper. Leave nothing stranded in the middle. Fill by what the keeper and the visitors use, never to a count: neither empty nor crammed.
4. **Give every object a real room's reason,** rugs and what hangs on the walls included. Look up how such rooms are arranged before placing by eye.

In a redesign, move only what the request or the room's purpose needs.

## Place the pieces

- **Paths:** leave at least 0.76 m between pieces on any route. A dreamer is 0.6 m wide, and a narrower gap may hold no cell of the walk raster. Then run `sector-goldens.test.ts`, `seat-reach.test.ts`, and `splash-reel.test.ts`.
- **Keeper:** centered behind the counter.
- **Seats:** tucked to their table with 0.05–0.1 m between, facing it. Paired armchairs face each other over a low table with 0.76 m between each and the table, since an armchair is entered from its front alone. A bar stool stands about 0.23 m from the counter.
- **Windows:** a room picks its own window modules, over low furniture only. A tall piece (over 1 m tall and 0.5 m wide) and a wall-hung one go on solid wall. Prefer the north and west walls for a tall piece: the camera looks in from the south-east, so on the other two it hides what is behind it.
- **Wall-hung pieces:** yaw 0 on the north wall, 90 on the west wall, each offset by half its depth and lifted by `elevation`.
- **Models:** the bed's pillow is at −X. Jars stand on `jar-shelf`, and `wall-shelf` is the wall-hung one.

## Audit the geometry after every change

Do not rely on renders alone. Check, from the sector file and the registry:

- floor pieces overlapping
- what each raised piece stands on, with top heights measured by `glb_surface_report.py` in the asset repo
- wall-hung pieces over a window, over each other, or behind something tall
- tall pieces in front of a window
- the keeper's reach: a flood fill with `canStand` and `isLegalMove` from the door's arrival point and from the spawn to within speaking distance

In a room of the stone, timber, clay, or barn set, the walls are the `modelId`s that include `-room-` and do not end in `-threshold`. The hive, cave, nave, hold, and hut rooms have walls of their own (`wax-wall*`, `cave-wall-*`, `nave-wall*`, `hold-wall*`, `hut-*`). Never go by an id's prefix: `wall-torch` is no wall.

For a second opinion, give a reviewer the renders and a dump of the placements. Ask whether each item serves the room's purpose, whether every item can be walked to, whether groups are right and paths clear, and whether anything is lonely, crowded, or nearly touching. Say up front that seats tuck to their tables.

## Turn an outdoor prop for a reason

Every prop with a front needs a rotation one sentence can justify. Name first what it serves (a crossing, a door's step, a stretch of street) and turn it toward that. Then check it against the wall behind it, the way people pass, its neighbors, and the fixed camera. Show the placement with that sentence for each piece.

## Join town walls

- `stone-wall` is 2.56 m long, 0.64 m thick, and 2.56 m tall. `stone-wall-corner` is 1.6 × 1.6 m with two arms reaching from its corner: east and south at yaw 0 (a north-west corner), north and east at 90 (south-west), west and north at 180 (south-east), and west and south at 270 (north-east).
- Let a wall meet another only in a corner piece or a flush butt. Plan each run so that the span between joints is a multiple of the straight's length. Two straights overlapped in mid-run, or a run through a wall across it, read as broken masonry.
- At a gate, place a corner piece that turns the wall inward along the passage. The opening then keeps the passage's width and needs no T-piece.
- The bevels where two straights meet are the kit's design, not a gap.
