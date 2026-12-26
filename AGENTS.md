# Somnio

A browser-based mini-MMORPG with a 3D world. A TypeScript gameplay server, an admin CLI, and a Three.js browser client in one npm workspace, plus a localhost-only web map editor under `packages/web/`.

## Tech Stack

- Node 24 (`.nvmrc`), TypeScript run directly through Node's type stripping — nothing is compiled, so every package's `exports` point at `.ts` sources
- Hono + `@hono/node-server` for HTTP, `ws` for the two WebSocket routes, Kysely over `pg` for Postgres, `argon2` for password hashing, pino for logging, commander for the CLI
- Vitest for every suite; `@testcontainers/postgresql` for the integration projects
- Three.js + Vite for the browser client

## Package graph

```
packages/protocol   # message catalog, the sector view, `{tag, payload}` codec — imports nothing
packages/core       # game models (sector, character, inventory, world clock), the world of
                    # spaces and doors, geometry, collision and ground height, the rules of
                    # combat, levels and talents, speech, emotes and seats, gear, drops, the shop,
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

Module rules for the non-web packages: relative imports carry the `.ts` extension, `import type` for types, no `enum`, no constructor parameter properties (`erasableSyntaxOnly`), `with { type: 'json' }` for JSON imports. The web package keeps its Vite conventions.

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

- `packages/protocol/AGENTS.md`: the wire protocol. Framing and frame sizes, the pre-login limit, characters, joining, interest, what others see of a dreamer, and what breaks the wire (`helloVersion`).
- `packages/core/AGENTS.md`: the index of the gameplay rules and their frames (movement, doors, acting, abilities and effects, threat, elites, bosses, gear, trading, drops, speech, posture (emotes and seats), moving another dreamer (swap, push, drag), pools and condition, falling and raising, fixtures and services, levels, talents, paths, peoples, roles and masters, quests, handling things, the bounty board), the sector format, the model registry, and the sound registry, which live in `packages/core/docs/`.
- `packages/data/AGENTS.md`: the database's bounded waits (every query's timeouts), the schema, and the migrations (registered, not discovered, and what each did).
- `packages/web/AGENTS.md`: the browser client's golden frames and wire conformance, `window.somnio`, the frame budget, and hosting, and the index of the rest (the HUD, input, the scene, loading the models, the splash reel, sound, the web map editor, and the web asset pack), which lives in `packages/web/docs/` and in the `AGENTS.md` of `packages/web/src/audio/`, `packages/web/src/editor/`, and `packages/web/src/splash/`.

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

CI on GitHub Actions (`.github/workflows/ci.yml`): `static-checks`, `unit-tests`, `integration-tests`, `wire-conformance` (compose-built server image), `docker-smoke` (the full topology through the proxy, including the 401 on `/admin`), and `publish-server` and `publish-web`, which run only on `main` after the gates pass. A push or pull request that changes only prose for people and agents (`paths-ignore` in `ci.yml`) runs no CI, so it publishes nothing. A run on `main` is never cut off, since one stopped while publishing could leave `latest` naming a different commit for each image. A newer push waits for it and replaces any run still waiting, so images publish in commit order.

## Code Conventions

- **Exhaustive switches**: `typescript/switch-exhaustiveness-check` is on, and the message and state switches list every case so a new tag is a type error, never a silent fallthrough.
- **Literal sets**: a vocabulary (`GAITS`, `ENTITY_KINDS`, `SECTOR_KINDS`, `ROLES`, `SPECS`, `CONDITIONS`, `EMOTES`, `FORCED_MOVES`, `MOVE_KINDS`, `POSES`, `SEAT_SIDES`, `ABILITY_PHASES`, `SPAWN_HOURS`, `NPC_POSES`, `THING_VERBS`, `HANDLING_STATES`, `EQUIP_SLOTS`, `BRACELET_SLOTS`, `HANDS`, `AVOIDANCES`, `LANDED_KINDS`, `RARITIES`, `TIERS`, `LOOT_KINDS`, `NIGHTMARE_RANKS`, `TELEGRAPH_KINDS`, `SERVICES`, `BOUNTY_OBJECTIVES`, `QUEST_SHARE_OUTCOMES`, `LISTENER_ROLES`, `QUEST_STANDINGS`, `PEOPLES`, `BODY_REGIONS`, `SOUND_VARIATIONS`, `FIXED_CUES`, `FALL_CUES`, `HANDLE_CUES`, `EQUIP_KINDS`, `HIT_CLASSES`, `MONSTER_MATERIALS`, `MONSTER_BLOWS`, `CREATURE_CRIES`, `COMPANION_KINDS`, `COMPANION_CRIES`, `BOSS_SOUND_MOMENTS`, `FOOTSTEP_SURFACES`, `GROUND_SURFACES`, `STEP_FEET`, `STEP_GROUNDS`, `ACTION_VOICES`, `HAND_TURNS`, `HANDLED_KINDS`, `BOSS_MOMENTS`, `BUD_OUTCOMES`, `MOVEMENT_TURNS`, `SUMMONED_KINDS`, `BROOD_KINDS`, `HIDING_PLACES`, `CON_COLORS`) is an `as const` array with its union derived from it, pinned to its literals by a test. A wire vocabulary is validated on decode with `requireStringEnum`. `PEOPLES` is the exception: it lives in core, which protocol cannot import, so `createCharacter.people` decodes as a string and the character handler checks it. The `people` the server sends, on a `characters` entry, on `enterSpace`, and on a player's `entity`, decodes as an id. The client keeps only a people it knows (`isPeople`) and draws a dreamer of any other in the placeholder body. Your Dreamers, the list after login, alone names an unknown people as sent. Talent ids are the same kind of exception: `TALENTS` lives in core, so a `talentId` decodes as an id (lowercase letters, digits, and hyphens) and the space checks it against `TALENTS`. Ability and effect ids, from `ABILITIES` and `EFFECTS`, are exceptions of the same kind. The `abilityId` of `useAbility`, `ability`, `cooldowns`, and a bar's place (on `setBar` and `progression`) decodes as an id that `isAbilityId` checks: the server checks it on `useAbility` and `setBar`, and the client on the others, an unknown one on a bar's place read as empty. The client draws only the `effects` entries `isEffectId` knows. Elite trait ids, from `ELITE_TRAITS`, decode as ids too, and the client keeps an elite's trait only when `isEliteTraitId` knows it. A named elite's id, from `NAMED_ELITES`, is the same, by `isNamedEliteId`. Items split: `EQUIP_SLOTS` and `RARITIES` are wire vocabularies in protocol, which core takes from there, while base and affix ids belong to `BASE_ITEMS` and `AFFIXES` in core, so a `baseId` and an `affixId` decode as ids, as does an item's own id (a UUIDv7), and a tier as a whole number of at least 1, which `inventoryOf` holds to core's `TIERS` (`isTier`). The server finds an item by its id in what the player carries and checks a base id against `SHOP`, and the client keeps only the items `inventoryOf` knows. Nightmare kinds belong to `MONSTER_KINDS` in core, so a trophy's and a bounty's `monsterKind` decode as ids, and the client draws only a trophy `trophyLabelKey` knows and keeps only a bounty `bountyOf` knows. Quest ids belong to `QUESTS` in core, so a `questId` decodes as either an id or a bounty's id, `bounty:<day>:<land>:<kind>:<objective>`, within `maxQuestIdUTF8Bytes`. The land is a sector's name, which may hold a colon, so `bountyIdParts` reads the kind and the objective from the end. The server takes only a quest `isQuestId` knows or a bounty it offers or holds, and the client keeps only what `questsOf` knows. A `carrierId` and a `thingId` decode as entity ids, and a thing's `group` as an id.
- **American English**: types, properties, message names, Postgres column names, file names, comments, and docs are written in American English (meters, center, color, armor, neighbor, gray), and only user-facing strings stay localizable. A name that is stored or shared with the asset pack keeps its spelling, since changing it would take a migration or an asset rename. Those are the base ids `sabre` and `trousers`, and the asset stems.
- **Testing**: Vitest, one project per package; integration suites under `test/integration/` start their own Postgres. A live-server suite polls the router down to zero players in `afterEach`: a closed socket's server-side unregister and `leave` broadcast outlive the client's close event, so without it the next test's joiner can receive the previous test's stale `leave`. A test that sweeps many points collects what breaks its rule and expects that list to be empty once at the end, since an `expect` a point takes most of the time limit.
- **No `.turbo/` references** in code or comments: nothing names a plan, spec, or other file under it, or carries its traceability tags (a spec's requirement ids, a plan's step or shell numbers); state the rule itself instead. The `.gitignore` pattern that keeps it out of git is the exception. Since git ignores `.turbo/`, anything a later change depends on finding in the repo goes to a tracked path (`Docs/`, beside the code), checked with `git ls-files --error-unmatch`.
- **No private infrastructure** in tracked files: the repository is public, so never name the deployment repository, its paths, a host other than the public one, an address, or a token. Write "the deployment repo". A leaked string lives in every commit since it landed, so an amend does not remove it.
- **Testable time**: a type that reads the clock takes a defaulted closure (`now: () => number = () => performance.now()`, plus `wallNow` where epoch time matters), and stateless math takes the elapsed time or the timestamp as a parameter (`SpaceActor.step(elapsedSeconds)`, `GameplayPredictor.runTick(nowMs)`). There is no `Clock` interface. Elapsed time uses the monotonic clock. A test hands in a mutable object read through the closure, or literal values, never wall time.

### Localization

Every user-facing string is looked up through a bilingual `{key: {en, de}}` JSON catalog whose keys **are** the English source strings, so an unresolved key falls back to readable English rather than a developer identifier. Three catalogs ship: `packages/core/data/catalog.json` (the names of the peoples, roles, items, talents, nightmares, elites, and trophies, the suffixes of the affixes, the quests' titles and objective lines, a bounty's included, the sets' titles and steps, and the sights' titles and lines), `packages/cli/src/catalog.json` (the twelve admin lines), and `packages/web/src/i18n/catalog.json` (everything the browser renders that the core catalog does not define). `packages/core/src/i18n/catalog.ts` holds the shared reader, merger, formatter, and `catalogViolations`, which checks an allowlist of rendered keys for en/de presence, placeholder parity (`%@` / `%1$@`), and the no-Unicode-ellipsis rule — ASCII `...` throughout. A soft hyphen is written in a catalog file as the escape `\u00AD`, since a raw one is invisible in a diff and an editor, and `packages/web/test/i18n.test.ts` reads each catalog file's text for a raw one.

Each consumer pins its allowlist: `RENDERED_KEYS` in `packages/web/src/i18n/index.ts` and in `packages/cli/src/catalog.ts`. `packages/web/test/i18n.test.ts` additionally scans every `.ts` file under `src` for `t(...)` / `lookup(...)` literals and fails on any that is absent from `RENDERED_KEYS`, and on any allowlisted key nothing renders. The web merge reports collisions between the core and web catalogs and a test pins that set to empty, so a duplicated key fails rather than letting import order pick the winner.

The English a player reads is American English (Vigor, Defense, Channeling), which `i18n.test.ts` checks in every catalog's English. The names of items and trophies, quests, talents and their abilities, nightmares, and the role sets are in Title Case ("Courier Straw Hat", "%@ of the Bulwark", "Into the Crypt", "Deep Mend"). Small words after the first (a, and, for, of, the, and the like) stay lowercase, and a core catalog test holds every such name to that. A name keeps its Title Case inside a line ("Gather %@ Cracked Skulls from Skeleton Warriors."). A stat an item gives is named in Title Case too ("+%@ Damage a second", "+%@%% Swing Speed", "+%@ Health a Mend"), while the Stats tab's row labels ("Damage a swing", "Ward strength") are interface labels and stay in sentence case. German keeps its own capitalization.

World words are English, and cosmology and the peoples' names are Latin. German translates the English and leaves the Latin as it is. NPC dialog and a boss's lines are the server-rendered text that is translated. A sector file holds an NPC's `greeting`, its `greetings` for a people, and each step of its `dialog` in English, `BOSS_MOVES` a boss's lines (`packages/core/src/monsterKinds.ts`), and `packages/core/data/dialog.json` maps each English line to `{en, de}`. `localizedDialogLine` looks a line up, says a line the catalog lacks as written, and substitutes `$name`. It is a catalog of the same shape, held to `catalogViolations`. A core test requires an entry for every greeting, a people's included, and every step a committed NPC says, and for every line a boss says, which names no one. Each entry's German names the player as often as its English and is not blank. Each language stays within the sector reader's line budget (100 graphemes, each `$name` counted as 12) and within the say cap once every `$name` becomes the longest character name.

## Agentic Setup

Skill kit at `Skills/`, symlinked from `.claude/skills/` (Claude Code) and `.agents/skills/` (Codex CLI). Both tools share the same set:

- `writing-for-interfaces` — upstream-derived UI-copy guidance (provenance and copyright notice in `Skills/ATTRIBUTION.md`)
- `somnio-server`, `somnio-cli`, `somnio-web` — run each component locally against the dev server
- `somnio-editor` — serve the localhost web map editor and drive it with `agent-browser`

`AGENTS.md` is the shared instructions file; `.claude/CLAUDE.md` is symlinked to it so Claude Code picks up the same content. Each `AGENTS.md` under `packages/` (see "Instructions by package") has a `CLAUDE.md` symlink beside it for the same reason. The files under `docs/` have none, since they load only when read.
