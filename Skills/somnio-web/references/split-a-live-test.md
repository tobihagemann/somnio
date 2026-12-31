**Split a live test among testers.** When a change needs more scenarios than one tester gets through, give two or three subagents a share each, all from the same checkout. Put in one share the scenarios that change the same account or rely on each other's outcome. Keep a scenario that expects nothing to happen beside the control that shows it would. Leave out what measures frame times and run it alone afterwards, since other browsers slow the frames.

Build the asset pack first. Write one contract file in your scratch directory, outside the checkout, and have each tester's prompt name it, the tester's share, and its scenarios. The contract holds:

- **What to load**: the `/somnio-web` and `/somnio-server` skills first, then each recipe before using it.
- **A table with a row per share**: its server port, its Vite port, its database, the prefix of its browser sessions' names, and its scratch directory, a fixed absolute path. The server runs as the notes of `/somnio-server` describe for a run beside another, and Vite as Step 2 of `/somnio-web` does.
- **The share's names in place of the recipes' own**: every `agent-browser` command carries `--session <prefix>-<name>`, also where a recipe shows none, or `a`, `b`, `de`, or `phone`. Every database command names the share's database where a recipe says `-d somnio`. Without this, testers drive each other's page and write to the shared dev database.
- **Who starts what**: each tester starts, restarts, and stops its own server and Vite, which end with it. So a tester sent on for a retest starts them again.
- **What all share and leave alone**: the Postgres container, the checkout, its `node_modules`, and the asset pack. Nobody edits the checkout, you included, until the last tester is done, since Vite reloads every tester's page on a change.
- **How state is staged**: by the SQL of "Give a character a role, a level, talents, or pools" and "Relocate the character", only when those recipes allow it. In a script, write `podman` where `docker` is a shell alias for it, since a script does not see aliases.
- **How a verdict comes about**: from real clicks, keys, and touches in the running page, read from `window.somnio` or a screenshot. The source may be read to find a control, never to decide. A timeout under load is tried again before it counts.
- **What to write down**, in the share's scratch directory: each port, process group, session, and database as it is created, and each verdict with its evidence in `results.md` as soon as its scenario ends.
- **Oddities**: report anything strange seen beside the scenarios, however small, and whether `git show <base>:<path>` shows that it is older than the change. The contract names `<base>`, the commit the change starts from.
- **The end**: close the sessions by name, dump the database, stop the process groups with the sandbox disabled, confirm that the ports are free, drop the database, and check that `git status --porcelain` of the checkout reads as at the start.

```bash
docker exec somnio-pg pg_dump -U postgres <database> > <scratch>/<database>.sql
# for a retest, into a database created anew:
docker exec -i somnio-pg psql -U postgres -d <database> -v ON_ERROR_STOP=1 < <scratch>/<database>.sql
```

Run no suites or builds of your own meanwhile, which slow the testers into timeouts. After the fixes, retest what failed and what shares a file with a fix. The dump saves making the accounts again, but holds the state the scenarios left, so stage each one anew.
