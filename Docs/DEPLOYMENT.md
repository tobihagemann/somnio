# Deployment

The deployment detail behind the Deployment section of the root `AGENTS.md`, which keeps TLS at the proxy and `SOMNIO_DEV_DEFAULTS`. A "see ..." names a subject in a file the root `AGENTS.md` lists under "Instructions by package".

Server runtime configuration is resolved from environment variables (`packages/server/src/config.ts`, `packages/data/src/postgresConfig.ts`):

| Variable | Default | Required |
|----------|---------|----------|
| `SOMNIO_HTTP_HOST` | `0.0.0.0` | no |
| `SOMNIO_HTTP_PORT` | `17662` | no |
| `SOMNIO_ADMIN_TOKEN` | `dev-admin` with `SOMNIO_DEV_DEFAULTS=1` | otherwise yes |
| `SOMNIO_SECTORS_DIR` | `packages/core/fixtures/sectors` with `SOMNIO_DEV_DEFAULTS=1` | otherwise yes |
| `SOMNIO_DATABASE_URL` | the `somnio-pg` dev container (`postgres://postgres:postgres@localhost:17663/somnio`, TLS off) with `SOMNIO_DEV_DEFAULTS=1` | otherwise yes |
| `SOMNIO_DATABASE_TLS` | `require` | no (`disable` for a local Postgres) |
| `SOMNIO_TRUST_PROXY` | unset: the per-address pre-login limits are off | no (`1` behind a reverse proxy, `0` when clients connect directly) |
| `SOMNIO_DEV_WORLD_HOUR` | unset: the world clock follows the wall clock | no (an hour from 0 up to 24; refused without `SOMNIO_DEV_DEFAULTS=1`) |

The world clock is read off the server's wall clock: a world day to each real hour, with world midnight on every full UTC hour, so the sun rises at :15 past each hour and sets at :50. `SOMNIO_DEV_WORLD_HOUR` sets it to that hour at boot, and it runs on from there, so a check can stage the night. Set without `SOMNIO_DEV_DEFAULTS=1`, or outside its range, it refuses to boot.

`SOMNIO_TRUST_PROXY` says where a client's address comes from, which is what the per-address limits count logins, registrations, `/admin` bearers, and sockets against (see "Pre-login limit" in `packages/protocol/docs/limits.md`). `1` reads the last `X-Forwarded-For` entry, the one the proxy appended itself, and falls back to the socket address when the header is missing or that entry is not an IP address. It is right only when exactly one trusted proxy fronts the server. Behind two, the last entry is the outer proxy's address, which every client shares, and anything that can dial the server directly can forge the header. `0` reads the socket address and ignores the header. Any other value refuses to boot.

Unset or empty, the server limits no address rather than guessing. Counted against the socket address behind a proxy, every client would share the proxy's address, and one person's failures would refuse everyone. The account budget, the login deadline, the character-card deadline, and the total caps on sockets awaiting login and on sockets on the card count no address, so they stay on. Outside `SOMNIO_DEV_DEFAULTS=1` the server logs one error record at startup through the gameplay logger. The `SomnioServer ready` record names the mode in `prelogin_limit`: `proxy`, `direct`, or `off`.

The server exposes `GET /health` (unauthenticated, returns 200 / 503 based on a `SELECT 1`), `WS /ws` (gameplay), and `WS /admin` (operator CLI; pre-upgrade `Authorization: Bearer $SOMNIO_ADMIN_TOKEN` gate — a missing or wrong bearer answers **401**). While the per-address limits are on (`SOMNIO_TRUST_PROXY` is `1` or `0`), an address has ten failed bearers, then one more per minute, so nothing guesses the token at speed. Past that its upgrade answers **429** before the bearer is compared. A correct bearer gets its attempt back. The WebSocket routes are dispatched on the HTTP server's `upgrade` event; the Hono app carries only `/health` and the 401 for a plain request to `/admin`.

`docker-compose.example.yml` runs the full topology — `db`, `server`, `web`, and a `proxy` that is the public surface. The proxy serves the client at `/` and routes `/ws`, `/admin`, and `/health` to the gameplay server; production replaces it with Traefik doing the same split by router priority. The client's endpoint is origin-relative, so `/` and `/ws` **must** share an origin. `web` is `expose`-only, but `server` also publishes `127.0.0.1:17662` alongside the proxy, loopback-bound. That mapping is load-bearing for the `wire-conformance` CI job, which dials the server directly rather than through the proxy. Production publishes only the proxy. The server, `web`, and `proxy` all listen on `8080` inside the network, so the server's published mapping is `127.0.0.1:17662:8080`. That inner `8080` comes from the image's own `ENV SOMNIO_HTTP_PORT`, which the compose file deliberately leaves unset so a dropped `ENV` fails the health check instead of being masked.

The example carries no secrets, since the repository is public. Compose refuses the file until `SOMNIO_DB_PASSWORD` and `SOMNIO_ADMIN_TOKEN` are set, in the environment or an `.env` file beside it.

The root `Dockerfile` is a `node:24-alpine` multi-stage build: a `deps` stage runs `npm ci --omit=dev --workspace packages/server` over the workspace manifests, and the runtime stage copies that install tree whole (so the `node_modules/@somnio/*` symlinks keep resolving into `packages/*`) plus the four server-side packages' sources and the committed sector fixtures at `/opt/somnio/sectors` (the `SOMNIO_SECTORS_SOURCE` build-arg, default `packages/core/fixtures/sectors`, guarded so an empty or sector-less source fails the build rather than the first boot), so the image carries the world it serves. It takes a **required** `BUILD_VERSION` build-arg (no default; the build fails without it), exposed as `ENV SOMNIO_SERVER_VERSION`, which the admin `version` verb reports.

Both images upgrade the base image's system packages at build time, so a rebuild picks up a security fix without waiting for a new base image. A new `BUILD_VERSION` keeps that step out of the build cache, while a local rebuild that repeats `BUILD_VERSION=local` needs `--no-cache` to run it again. The server image also drops npm, because the packages npm bundles for itself can trail a security fix too and nothing in the image runs it.

The upgrade covers the server image's system CA bundle, so a rebuild picks up a distrusted CA's removal as well. The server image's `ENV NODE_OPTIONS=--use-openssl-ca` makes Node verify TLS, which for the server is the Postgres connection, against that system store. Without it Node uses its own bundled CA list, which only a Node release updates. `--use-system-ca` would not do, because it adds the system store to the bundled list rather than replacing it. The `docker-smoke` job asserts that the running server carries the setting. The web image's nginx makes no outbound TLS connection, so it trusts no CA store.
