**Trigger NPC dialog.** Dialog arrives as a `serverSay` frame — there is no dialog-specific verb — so it lands in the chat scrollback. Walk within 2 m of the NPC and it greets the player with its greeting, unasked: once per approach, and not again within 30 s. A press on it, as in "Select, and slot 1", opens its panel when it has one (`window.somnio.servicePanel()`). The press also brings the steps of its dialog that fit the player, by role or by where a quest stands for them, each its reading time after the last. The press that walks the player up brings the first step about 1 s after the greeting, which comes first even when the press reaches the NPC before the greeting would have. Pressing it again brings the next step at once, though at least 1 s after the last line. An NPC with no step that fits the player says nothing past its greeting. While it talks to one bot, its greeting to another that walks up waits for that conversation to end.

```bash
agent-browser eval 'window.somnio.entities().filter((e) => e.kind === "npc")'
# tap the ground beside the NPC (the Walk recipe) until the player is within 2 m, then:
agent-browser wait --fn 'window.somnio.chatHistory().length > 0'
agent-browser eval 'window.somnio.chatHistory().at(-1)'
```
