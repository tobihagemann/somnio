---
name: somnio-server
description: "Run the gameplay server locally (Postgres + dev env on port 17662) for local play and testing. Use when the user asks to run, start, or stand up the dev/local server, or needs a server for the browser client or admin CLI to connect to. Production deploys are handled in the deployment repo."
---

# Run Server (Local Dev)

Runs the gameplay server locally on port 17662 against a Postgres container — the backend the browser client and admin CLI connect to during development.

## Step 1: Ensure Postgres is running

Convention: a `somnio-pg` container (postgres:16) on host port **17663**, Somnio's assigned database port.

```bash
docker ps --filter name=somnio-pg
# if not listed, it has likely EXITED rather than never existed — check and restart:
docker ps -a --filter name=somnio-pg
docker start somnio-pg
# only if truly absent:
docker run -d --name somnio-pg -p 17663:5432 -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=somnio postgres:16
```

Run these container commands with the sandbox disabled. Sandboxed, they fail with "Cannot connect to Podman ... operation not permitted" whatever state Podman is in. Unsandboxed, the same message ending in `connection refused` means the Podman machine is stopped: run `podman machine start`, then start the container.

The container can exit silently between sessions (podman machine hiccups). A server started against the dead container fails at startup with a connection error from the readiness probe — that signature means "start the container", not a code bug and not a reason to re-create the container.

A running machine can still break its containers while its own network works. The signatures are an image build whose `npm ci` fails with `getaddrinfo EAI_AGAIN`, or a `docker run` refused by an overlay mount `input/output error`, while `podman machine ssh getent hosts registry.npmjs.org` resolves. For the build, give each image the host's network instead, which restarts nothing. `docker build --network=host -f Dockerfile --build-arg BUILD_VERSION=local -t docker.io/library/<project>-server:latest .` builds the server, and the same with `-f packages/web/Dockerfile` and `-t docker.io/library/<project>-web:latest` builds the client, after `mkdir -p assets` when the checkout has no pack there. `<project>` is the compose project, the checkout directory's name (`somnio` in the main checkout), so the tags are the images compose looks for. The machine's resolver can still answer `SERVFAIL` now and then, so a build on the host network may fail with `EAI_AGAIN` all the same. Pin the registry for it then, which restarts nothing either: add `--add-host registry.npmjs.org:<address>` to the build, with one of the addresses `podman machine ssh getent hosts registry.npmjs.org` printed. `docker compose -f docker-compose.example.yml up --no-build --wait` then runs the images. When that fails too, or for the overlay mount error, restart the machine (`podman machine stop`, then `podman machine start`), run `docker start somnio-pg`, and retry the build or run that failed. Ask first: the restart stops every container in the machine, the dev database other sessions may be using included.

The migrator refuses a database carrying an earlier schema (`LegacyDatabaseError`): the Swift-era one or an earlier TypeScript one, whose `kysely_migration` table holds a `0001_initial` or `0001_metric_world` row. Reset one with `docker exec somnio-pg psql -U postgres -c 'DROP DATABASE somnio' -c 'CREATE DATABASE somnio'`; that drops the dev account and its characters, so the next login shows "Bad credentials" until you register again.

On teardown use `docker stop somnio-pg` — keep the container; `docker rm`-ing it drops the dev account and its characters the same way.

## Step 2: Install

```bash
npm ci
```

Node 24.17.0 or newer (`.nvmrc`). Nothing is compiled: Node runs the TypeScript sources directly, so a source change takes effect on the next start. A running server keeps the old code in memory, so restart it after editing.

Check for a stale instance holding the port before launching. A leftover server from an earlier session serves stale code while the new instance fails to bind, which reads as a healthy-but-wrong server.

```bash
curl -fsS --max-time 2 http://127.0.0.1:17662/health
```

- Exit 7 (connection refused): the port is free.
- Any other result, a 503 (exit 22) or a timeout (exit 28) included: something holds the port.
  - A server you started: stop it and launch it again (Step 3).
  - Any other server may be another session's. Run beside it on a free port with a database of its own (see Notes), or ask before stopping it. A sandboxed `lsof` cannot see another command's process, so find its PID with `lsof -nP -iTCP:17662 -sTCP:LISTEN` run with the sandbox disabled.

## Step 3: Run the server

Launch as its own tracked background process. It runs inside the command sandbox, which allows binding the listen port and the localhost Postgres connection. A sandbox that denies either fails boot with one line on stderr (the background task's output) naming `listen EPERM` or `connect EPERM`; relaunch that with the sandbox disabled. `connect ECONNREFUSED` on 17663 is the stopped container (Step 1), not the sandbox.

Launch from the **main session, never from inside a subagent**: a background process started by a subagent is terminated the moment that subagent completes, so a verification subagent that restarts the server hands back a dead server. A subagent that finds the server down should report it for the main session to restart, not restart it itself.

```bash
SOMNIO_DEV_DEFAULTS=1 \
SOMNIO_DATABASE_URL=postgres://postgres:postgres@localhost:17663/somnio \
SOMNIO_DATABASE_TLS=disable \
SOMNIO_ADMIN_TOKEN=dev-admin \
SOMNIO_HTTP_HOST=127.0.0.1 SOMNIO_HTTP_PORT=17662 \
node packages/server/src/main.ts
```

`SOMNIO_DEV_DEFAULTS=1` is the explicit opt-in for the development fallbacks (the `dev-admin` token, the committed sector fixtures, the localhost database); without it a missing variable refuses to boot. The server applies pending migrations on boot (including on a fresh empty database), so there is no manual migration step. `SOMNIO_SECTORS_DIR` defaults to the committed map fixtures (`packages/core/fixtures/sectors`); set it to load a different sector directory.

Sectors and the model registry are loaded **once at startup** — after editing any `.somnio-sector` fixture or `packages/core/data/ModelRegistry.json`, restart the server or it keeps serving the old map data and colliders. A sector or registry that does not parse, or a world `buildWorld` refuses, fails startup (`packages/core/docs/sector-format.md` lists the cases). A door that is not half of a sound pair is logged as a `world issue` and left inert while the server still boots, so read the startup log after a map edit.

Logs go to stdout as JSON and to `./logs/gameplay-log.log` and `./logs/admin-log.log` under the working directory (the admin `log`/`weblog` verbs read those files).

## Step 4: Verify

```bash
curl -fsS http://127.0.0.1:17662/health   # expect {"status":"ok","db":"ok"}
```

## Notes

- Port 17662 is Somnio's assigned dev port and the browser client's Vite proxy target, so the client reaches it with no override.
- The admin CLI connects to `ws://127.0.0.1:17662/admin` with token `dev-admin`, which is also what it falls back to with no environment set.
- For a test run kept apart from the dev account and other servers, give it a database of its own: `docker exec somnio-pg psql -U postgres -c 'CREATE DATABASE <name>'`, then run Step 3's command with `SOMNIO_DATABASE_URL=postgres://postgres:postgres@localhost:17663/<name>`. Boot migrates it, so nothing else is needed. Bind a free `SOMNIO_HTTP_PORT` and launch `main.ts` by its absolute path from a scratch working directory, so the run's `logs/` stay apart from the dev server's. Give that directory as a fixed absolute path the sandbox can write, such as one under the session scratchpad, not under `$TMPDIR`, which names a different directory once a command runs unsandboxed. A web client reaches it through `SOMNIO_DEV_GAMEPLAY_ORIGIN`. Stop the server before dropping the database, since its open connections block the drop.
- Boot applies a new migration to whatever database it points at, and nothing rolls it back. A migrated database never re-runs that migration after an edit, and fails boot once it is renamed or dropped. Run a change that adds a migration on a database of its own until it is committed, so the dev `somnio` database is not migrated by a preview.
- To smoke-test a migration over rows the previous schema wrote, give it a database of its own as above, then bring that database to the previous schema before the new server sees it. In a `*.tmp.ts` under `packages/data`, run a Kysely `Migrator` whose provider lists only the earlier migrations, and insert rows carrying the old values. Hash the account's password with `hashPassword` from `@somnio/data`, or the login answers `badCredentials`. Then boot the server on that database, log in with the `/somnio-web` skill's Node login script, and check the frames the join sends. Delete the `*.tmp.ts` afterwards, since typecheck, lint, and knip all read `packages/data`.
