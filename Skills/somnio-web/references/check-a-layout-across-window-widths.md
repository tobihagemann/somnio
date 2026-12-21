**Check a layout across window widths.** A `set viewport <width> <height>` on an open page resizes it and the client lays out again, so one session can judge a panel at several widths without reloading. happy-dom does no layout, so measure a width rule here: compare rects in pixels rather than judging from a screenshot alone. The HUD's parts are:

- `.hud-unit--self`, the player's own frame, top left
- `.hud-unit--target`, the target frame, top center
- `.hud-clock`, the time and the place name, top right
- `.hud-belt`, bottom center: the `.hud-globe--health` and `.hud-globe--spirit` globes, `.hud-belt__panel` with the Balance arc, the `.hud-slots`, and the level bar, and the `.hud-menu` of Players, Character, Talents, Quest log, and Settings right of the Spirit globe
- `.hud-chat`, the chat, bottom left
- `.hud-tracker`, the quest tracker under the clock, with its heading `button.hud-tracker__head` ("Hide quests" or "Show quests (N)", the count held `.hud-tracker__held`, "4/10"), a `.hud-tracker__quest[data-quest="<questId>"]` per quest it lists, at most three, `button.hud-tracker__more` ("+N more", opening the Quest log) past those, and on a phone layout its `button.hud-tracker__fold` ("+N more" or "Tap to fold"); hidden with no quest held
- `.hud-quest-line` and `.hud-quest-banner`, under the target frame, each hidden while it says nothing
- `.hud-window--players`, `.hud-window--character`, and `.hud-window--quests`, the windows, each with its title alone in `.hud-window__head` and its ✕ (`button.hud-window__close`, "Close Players", "Close Character", "Close Quest log") on the panel's top-right corner. The Quest log's title carries its count (`.hud-window__count`, "4/10"), and it holds a `.hud-quest[data-quest="<questId>"]` per quest held, with its objective lines and, in `.hud-quest__actions`, a Share quest button (but on a trial or a bounty offered nowhere today) and a Give up button. The Character window has tabs (`[role="tab"][data-tab="items|stats"]`, on a finger `gear|items|stats`). Its doll `.hud-doll` holds the body `.hud-body` and a place per slot (`[data-slot="<slot>"]`, an empty one naming the slot), the purse `.hud-purse`, and the bag `.hud-bag`, a place per bag place (`[data-place="<0-23>"]`). An item is a `button.hud-item[data-item="<id>"]` in its place. `.hud-stats` holds the Stats tab's groups, a `.hud-stat[data-stat="<key>"]` per line
- `.hud-item-card`, an item's card, opened by a finger's tap or Enter on an item; `.hud-notice`, a refused drag's line; `.hud-ghost`, the item a drag carries

A hidden part's rect reads zero: open a window from the menu first, and give the player a target for the target frame. A surface shown in one game state only needs that state before the loop: the fallen notice, which takes the target frame's place, needs a fallen player, which the "Give a character a role, a level, talents, or pools" recipe sets up.

```bash
for w in 1280 760 700; do
  agent-browser set viewport $w 700
  agent-browser eval --stdin <<'JS'
(() => {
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

A negative gap is an overlap.
