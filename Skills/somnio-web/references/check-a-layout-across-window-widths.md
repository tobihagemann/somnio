**Check a layout across window widths.** A `set viewport <width> <height>` on an open page resizes it and the client lays out again, so one session can judge a panel at several widths without reloading. happy-dom does no layout, so measure a width rule here: compare rects in pixels rather than judging from a screenshot alone. The HUD's parts are:

- `.hud-unit--self`, the player's own frame, top left
- `.hud-unit--target`, the target frame, top center
- `.hud-nearby`, the dreamers near, under the own frame, with its heading `button.hud-nearby__head`, a `button.hud-nearby__one` per place, and `.hud-nearby__more` ("+2 more"), hidden with no one near and while a carrier's panel is open
- `.hud-map`, the small map, top right (`.hud--map-shown` on `.hud` while it shows)
- `.hud-clock`, the place name and the time, under the small map, or in its corner while it hides
- `.hud-belt`, bottom center: the `.hud-globe--health` and `.hud-globe--spirit` lanterns, and between them `.hud-belt__panel` with Balance (`.hud-balance`), the `.hud-slots`, and the level bar
- `.hud-menu`, bottom right, or above the belt in a window under 1364 px wide: Players, Character, Talents, Quest log, Map, and Settings
- `.hud-chat`, the chat, bottom left, or above the belt under 1364 px
- `.service-panel`, a carrier's panel, at the left, or at the right on a phone layout, its ✕ named "Close" and the carrier's name. Its `.service-body` scrolls, holding a `button.quest-line[data-quest="<questId>"]` per quest, or the page of the quest pressed (`.quest-page__head`, `.quest-story`), and its `.service-foot` stays in view: for a page and a master's trial what the quest asks and pays and the buttons, and at a trader and the smith Repair all while anything worn has worn. A trader's two tabs and the chest's shelves stand over the body in `.service-tabs`
- `.hud-tracker`, the quest tracker under the clock, with its heading `button.hud-tracker__head` ("Hide quests" or "Show quests (N)", or "Quest log" with `.hud-tracker--heading-alone` while a window needs the list's room and in a window under about 584 px tall, the count held `.hud-tracker__held`, "4/10"), a `.hud-tracker__quest[data-quest="<questId>"]` per quest it lists, at most three, `button.hud-tracker__more` ("+N more", opening the Quest log) past those, and on a phone layout its `button.hud-tracker__fold` ("+N more" or "Tap to fold"); hidden with no quest held
- `.hud-quest-line` and `.hud-quest-banner`, under the target frame, each hidden while it says nothing
- `.hud-window--players`, `.hud-window--character`, `.hud-window--talents`, and `.hud-window--quests`, the windows, at the right, each with its title on a banner (`.overlay-title`, on the Character window's the dreamer's name) and its ✕ (`button.fantasy-close`, "Close Players", "Close Character", "Close Quest log") on the panel's top-right corner. The Quest log says its count beside "Your quests" (`.hud-quests__count`, "4/10"), and it holds a `.quest-card[data-quest="<questId>"]` per quest held, with its picture, its heading, its lines, and, in `.quest-card__actions`, a Share button (but on a trial) and a Give up button. The Character window has tabs (`[role="tab"][data-tab="items|stats"]`, on a finger `gear|items|stats`). Its doll `.hud-doll` holds the body `.hud-body` and a place per slot (`[data-slot="<slot>"]`, an empty one naming the slot), the purse `.hud-purse`, and the bag `.hud-bag`, a place per bag place (`[data-place="<0-23>"]`). An item is a `button.hud-item[data-item="<id>"]` in its place. `.hud-stats` holds the Stats tab's groups, a `.hud-stat[data-stat="<key>"]` per line
- `.hud-window--map`, the big map, in the middle, or over the columns at both sides in a window up to 1240 px wide (`.hud--map-over-columns` on `.hud`), with its canvas `.hud-world-map__ground`, its legend `.hud-world-map__legend`, and "Find me"
- `.give-up-card`, the card the Quest log's Give up opens, in the middle of the screen over the windows and a carrier's panel
- `.hud-item-card`, an item's card, opened by a finger's tap or Enter on an item, and `.hud-item-card.amount-card`, the card that asks how many coins to drop; `.hud-wear-notice`, what a fall wore out, over the belt or at a phone's top edge; `.hud-notice`, a refused drag's line; `.hud-ghost`, the item a drag carries

A hidden part's rect reads zero: open a window from the menu first, and give the player a target for the target frame. A surface shown in one game state only needs that state before the loop: the fallen notice, which takes the target frame's place, needs a fallen player, which the "Give a character a role, a level, talents, or pools" recipe sets up.

```bash
for w in 1440 1100 860 760 540; do
  agent-browser set viewport $w 700
  agent-browser eval --stdin <<'JS'
(async () => {
  for (let frame = 0; frame < 4; frame += 1) await new Promise(requestAnimationFrame)
  const rect = (selector) => document.querySelector(selector).getBoundingClientRect()
  const box = rect('.fallen-notice')
  const self = rect('.hud-unit--self')
  const clock = rect('.hud-clock')
  return { width: innerWidth, boxWidth: box.width, gapLeft: box.left - self.right, gapRight: clock.left - box.right }
})()
JS
done
agent-browser set viewport 1280 720   # the other recipes assume a wide window
```

A negative gap is an overlap. The fallen notice never gets narrower than its content, so at 540 px it lies over the frames beside it, and only a gap worse than before the change is a finding there. A panel's rect includes its banner and leaves out its frame's soft shadow. A part's painted edge can also lie a pixel off its rect, as a portrait ring's does. Where a pixel matters, as for the 16 px a mouse's HUD keeps from the screen's edge, measure the painted pixels in a screenshot of the part alone.

A fix to one part of a row or a panel often pushes its neighbor out: one tab kept on a single line makes the next one wrap. So measure every part of the row or the panel, not only the one that was at fault, over all of these:

- German and English ("German UI")
- every count the row can hold, such as a chest's one to five shelves
- a list that is empty, short, and longer than the panel, with the panel's foot shown and hidden
- every tab, and a quest's page in the same panel
- a tall window and low ones, besides the narrow ones above: 1920 by 1080, 1366 by 650 (a small laptop's screen less the browser's bars), and about 1366 by 500. In each, count the list's entries shown whole, which should be no fewer than before the change, and check that the foot ends inside the panel. Then set 1280 by 720 again

After a change to a mouse's layout, also measure the phone layout before and after the change, the fallen notice included, in the session and at the size "Phone layout" gives. The two layouts share rules and custom properties in `hud.css`.
