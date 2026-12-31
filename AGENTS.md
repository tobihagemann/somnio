# Somnio

A browser-based mini-MMORPG with a 3D world. A TypeScript gameplay server, an admin CLI, and a Three.js browser client in one npm workspace, plus a localhost-only web map editor under `packages/web/`.

## Tech Stack

- Node 24 (`.nvmrc`), TypeScript run directly through Node's type stripping — nothing is compiled, so every package's `exports` point at `.ts` sources

## Package graph

```
packages/protocol   # message catalog, the sector view, `{tag, payload}` codec — imports nothing
packages/core       # game models (sector, character, inventory, world clock), the world of
                    # spaces and doors, geometry, collision and ground height, the rules of
                    # combat, levels and talents, speech, emotes and seats, gear, drops, the shop, the chest,
                    # quests, and bounties, the .somnio-sector codec, the model registry,
                    # the core catalog — depends on protocol
packages/data       # Postgres schema + its migrations, repositories, Argon2id hashing,
                    # SHA-256 session-token digests (unsalted so the digest column is directly
                    # searchable — safe because the token is a 256-bit CSPRNG value), the
                    # name policy — depends on core
packages/server     # gameplay/admin handlers, the per-connection actor, per-space
                    # simulation, world router, services, the HTTP/WS server, boot —
                    # depends on protocol + core + data
packages/cli        # admin CLI: command tree, transport, output rendering, its catalog —
                    # depends on protocol + core
packages/web        # browser client + web map editor — depends on protocol + core
```

The graph is enforced twice: each package's `package.json` declares exactly its `@somnio/*` dependencies (which is what `npm ci --workspace` links in the images), and the root oxlint config (`oxlint.config.ts`) forbids any other `@somnio/*` import under `packages/<name>/src/**`. Test files may reach outside it through `devDependencies`.

**Type stripping and `node_modules`.** Node never strips types under a real `node_modules` directory; it works here only because npm links the workspace packages as symlinks, which resolve back into `packages/*`. Never install them with `--install-links`, and the server image copies the whole install tree for the same reason.

## Build & Test

```
npm ci
npm test                 # every package's unit project; never starts a container
npm run test:integration # data + server integration projects over testcontainers Postgres (Docker or Podman)
npm run typecheck        # tsc --noEmit over both tsconfigs (web, and the rest)
npm run lint             # oxlint (type-aware), including the package-graph rule
npm run format:check     # prettier
npm run knip             # unused files, exports, and dependencies
npm run build            # the browser client's production bundle, then the editor-exclusion assertion
npm run dev              # gameplay server (dev defaults) and the Vite client together; needs the somnio-pg container
```

`npm test` runs every project listed in the root `vitest.config.ts`; the integration projects join only under `SOMNIO_INTEGRATION=1`, which `test:integration` sets. Under rootless Podman set `TESTCONTAINERS_RYUK_DISABLED=true`.

`npm test` starts no container but does bind loopback ports, so a sandbox that denies `listen` fails these files with `EPERM`: the server's live-socket suites (`packages/server/test/live/`, `admin-auth-gate`, `socket-close`) and the CLI's `transport.test.ts` start the gameplay server or a bare `ws` server, and `packages/web/test/editor-fs.test.ts` runs the editor's file middleware behind an HTTP server.

The server: `SOMNIO_DEV_DEFAULTS=1 node packages/server/src/main.ts` (env in `Docs/DEPLOYMENT.md`; the `/somnio-server` skill has the dev-container recipe). The CLI: `node packages/cli/src/main.ts <verb>`. Both run the sources directly, so a change takes effect on the next start.

## Instructions by package

This file holds what every package shares. The rest lives beside the code it describes, and Claude Code loads each file when it first reads a file under that directory. **Read the file for a subject before working on it from anywhere else**: a change under `packages/server` to a gameplay rule needs `packages/core/AGENTS.md`, and one to login or joining needs `packages/protocol/AGENTS.md`. The core and web `AGENTS.md` files are indexes: each names the file every subject of its package lives in, and a file under `docs/` loads only when it is read.

- `packages/protocol/AGENTS.md`: the wire protocol. Framing and frame sizes, characters, joining, interest, and what breaks the wire (`helloVersion`), with the limits on logins, sockets, and frames, what others see of a dreamer, and the vocabularies and ids in `packages/protocol/docs/`.
- `packages/core/AGENTS.md`: the index of the gameplay rules and their frames (movement, doors, explored ground, acting, abilities and effects, threat, elites, bosses, gear, trading, wear and repairs, fireworks, the chest, drops, speech, posture (emotes and seats), moving another dreamer (swap, push, drag), pools and condition, falling and raising, fixtures and services, levels, talents, paths, peoples, roles and masters, quests, handling things, the bounty board), the sector format, the model registry, and the sound registry, which live in `packages/core/docs/`.
- `packages/data/AGENTS.md`: the database's bounded waits (every query's timeouts), the schema, and the migrations (registered, not discovered, and how to write one).
- `packages/web/AGENTS.md`: the browser client's golden frames and wire conformance, `window.somnio`, and the index of the rest (the HUD, the maps, input, the scene, loading the models, the splash reel, sound, the web map editor, the web asset pack, the frame budget, and hosting), which lives in `packages/web/docs/` and in the `AGENTS.md` of `packages/web/src/audio/`, `packages/web/src/editor/`, and `packages/web/src/splash/`.

## Logging

pino, three logger roots chosen at the call site the way a subsystem chooses its label (`packages/server/src/logging.ts`): server records go to stdout only; gameplay records (`de.tobiha.somnio.server.gameplay.<category>`) additionally to `logs/gameplay-log.log`; admin records (`de.tobiha.somnio.server.admin.<category>`) additionally to `logs/admin-log.log`. Stdout is JSON, one record per line. The `logs/` directory is fixed relative to the working directory (the image's `WORKDIR` owns it), the files rotate by size, and the admin `logRemove`/`weblogRemove` verbs close and unlink the current file plus its archives — the next write reopens.

## Deployment

The gameplay server speaks **plain HTTP/WebSocket** — TLS is terminated by a reverse proxy at the deployment boundary. It listens on `SOMNIO_HTTP_HOST:SOMNIO_HTTP_PORT` (default `0.0.0.0:17662`) without certificates. Do not push TLS into the app process; the docker-compose example pins the proxy contract.

`SOMNIO_DEV_DEFAULTS=1` is the explicit opt-in for every development fallback. The image sets none of it, so a deployment that loses its environment refuses to boot rather than serving `/admin` on a well-known token; an empty `SOMNIO_ADMIN_TOKEN` counts as missing.

The rest of deployment is in `Docs/DEPLOYMENT.md`: the environment variables, the world clock, `SOMNIO_TRUST_PROXY` and the per-address limits, the endpoints, the compose topology, the server image, and its CA bundle. The database's bounded waits, the schema, and the migrations are in `packages/data/AGENTS.md`.

## Lint & Format

```
npm run format           # prettier --write
npm run lint:fix         # oxlint --fix
npm run knip             # unused files, exports, and dependencies (config in knip.jsonc)
```

The root `package.json` scripts are the single definition of every check. `npm ci` installs the husky pre-commit hook through the `prepare` script, which CI and the image builds skip by installing with `--ignore-scripts`. The hook runs lint-staged, which applies `oxlint --fix` and `prettier --write` to the staged files only, so a commit takes seconds. The full gate is CI's `static-checks` job (`format:check`, `lint`, `typecheck`, `knip`, `build`) together with its `unit-tests` jobs (`test`), all running those same scripts. Neither starts a container, since the integration projects are the `integration-tests` job.

`Scripts/bundle-web-assets.sh` runs inside the web image build on Linux and must not assume macOS: GitHub's Ubuntu runners leave `TMPDIR` unset, so a bare `$TMPDIR` under `set -u` aborts the script. Use `${TMPDIR:-/tmp}`.

CI is `.github/workflows/ci.yml`. Every commit on `main` that passes it publishes both images. A change to prose alone runs no CI and publishes nothing, except under `packages/`, where Prettier checks it (`paths-ignore`).

## Code Conventions

- **Literal sets**: before adding or changing a vocabulary (an `as const` array such as `GAITS`), or a frame field that carries an id, a base, a kind, or a people, read `packages/protocol/docs/vocabularies.md`.
- **American English**: types, properties, message names, Postgres column names, file names, comments, and docs are written in American English (meters, center, color, armor, neighbor, gray), and only user-facing strings stay localizable. A name that is stored or shared with the asset pack keeps its spelling, since changing it would take a migration or an asset rename. Those are the base ids `sabre` and `trousers`, and the asset stems.
- **Testing**: Vitest, one project per package; integration suites under `test/integration/` start their own Postgres. A live-server suite polls the router down to zero players in `afterEach`: a closed socket's server-side unregister and `leave` broadcast outlive the client's close event, so without it the next test's joiner can receive the previous test's stale `leave`. A test that sweeps many points collects what breaks its rule and expects that list to be empty once at the end, since an `expect` a point takes most of the time limit. It also expects how many points it looked at, since a sweep that reaches none passes.
- **No `.turbo/` references** in code or comments: nothing names a plan, spec, or other file under it, or carries its traceability tags (a spec's requirement ids, a plan's step or shell numbers); state the rule itself instead. The `.gitignore` pattern that keeps it out of git is the exception. Since git ignores `.turbo/`, anything a later change depends on finding in the repo goes to a tracked path (`Docs/`, beside the code), checked with `git ls-files --error-unmatch`.
- **No private infrastructure** in tracked files: the repository is public, so never name the deployment repository, its paths, a host other than the public one, an address, or a token. Write "the deployment repo". A leaked string lives in every commit since it landed, so an amend does not remove it.
- **Testable time**: a type that reads the clock takes a defaulted closure (`now: () => number = () => performance.now()`, plus `wallNow` where epoch time matters), and stateless math takes the elapsed time or the timestamp as a parameter (`SpaceActor.step(elapsedSeconds)`, `GameplayPredictor.runTick(nowMs)`). There is no `Clock` interface. Elapsed time uses the monotonic clock. A test hands in a mutable object read through the closure, or literal values, never wall time.

### Localization

Before writing or changing text a player or an admin reads (a catalog key in English or German, the name of an item, a quest, a talent, or a nightmare, an NPC's or a boss's line, a CLI line), or how a catalog is read or checked, read `Docs/LOCALIZATION.md`.

## Agentic Setup

Skill kit at `Skills/`, symlinked from `.claude/skills/` (Claude Code) and `.agents/skills/` (Codex CLI). Both tools share the same set:

- `writing-for-interfaces` — upstream-derived UI-copy guidance (provenance and copyright notice in `Skills/ATTRIBUTION.md`)
- `somnio-server`, `somnio-cli`, `somnio-web` — run each component locally against the dev server
- `somnio-editor` — serve the localhost web map editor and drive it with `agent-browser`

`AGENTS.md` is the shared instructions file; `.claude/CLAUDE.md` is symlinked to it so Claude Code picks up the same content. Each `AGENTS.md` under `packages/` (see "Instructions by package") has a `CLAUDE.md` symlink beside it for the same reason. The files under `docs/` have none, since they load only when read.
