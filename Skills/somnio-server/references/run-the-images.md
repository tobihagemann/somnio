# Build and run the images locally

Replays CI's `docker-smoke` and `wire-conformance` jobs, or runs the compose topology, under rootless Podman, where `docker` is an alias for `podman`. `<project>` is the compose project, by default the checkout directory's name, so the tags below are the images compose looks for. Run the podman commands with the sandbox disabled.

## Build

Build each image on its own. `docker compose build` runs the same `npm ci` and can lose minutes before it fails.

```bash
mkdir -p assets   # only when the checkout has no pack there
podman build --dns 1.1.1.1 -f Dockerfile --build-arg BUILD_VERSION=local -t docker.io/library/<project>-server:latest .
podman build --dns 1.1.1.1 -f packages/web/Dockerfile --build-arg BUILD_VERSION=local -t docker.io/library/<project>-web:latest .
```

- **Keep `--dns 1.1.1.1`, without `--network=host`.** The Podman machine's own resolver answers IPv6 lookups with `SERVFAIL`, which the server's Alpine build stage reports as `EAI_AGAIN`, so `npm ci` hangs and fails, on the host's network too. When the build still fails that way, add `--add-host registry.npmjs.org:<address>`, with an address `podman machine ssh getent hosts registry.npmjs.org` prints.
- **Check the disk before the web image.** It packs the repo-root `assets/`, and a full pack has filled the Mac's disk through the Podman machine. Compare `du -sh assets` with `df -h /`, or leave `docker-smoke` to CI. The server image alone is safe.
- **On an Apple silicon Mac,** smoke-test the native arm64 build: nginx cannot serve under emulation (`io_setup() failed`). A `--platform linux/amd64` pull takes over the shared base tag, so build with `--platform linux/arm64 --pull=always` afterwards.

## Run

```bash
export SOMNIO_DB_PASSWORD=local-db-password SOMNIO_ADMIN_TOKEN=dev-admin
podman compose -p <project> -f docker-compose.example.yml up --no-build --wait --wait-timeout 180
```

- Every compose call on this file, `exec` and `down` included, refuses to run without both variables, so export them again in each new shell.
- For `wire-conformance` alone, build only the server image and append `server` to the `up` command. `db` comes with it, and `web` and `proxy` stay down.
- `up --wait` without `--build` reuses the images as they are, so build first.
- The example publishes `127.0.0.1:17662` (server) and `127.0.0.1:17669` (proxy). To run beside a dev server, add a second `-f` file outside the checkout that names the built `image:` of `server` and `web` and gives `server` and `proxy` spare ports with `ports: !override ["127.0.0.1:<port>:8080"]`. A plain `ports:` adds to the example's instead of replacing them. Use a `-p` of its own. The `somnio-pg` container does not collide.
- Run the probes of `ci.yml`'s `docker-smoke` job, then `SOMNIO_CONFORMANCE_URL=ws://127.0.0.1:17662/ws npm run conformance`. With spare ports, put them in place of 17669 in the probes and of 17662 in the URL, or the checks hit the dev server. Give the `exec` probe the `-p` and `-f` of the `up` command. In zsh, rename the job's `status=` variable, which is read-only there. Under `bash -c` the `docker` alias does not exist, so write `podman`.
- Take it down with `podman compose -p <project> -f docker-compose.example.yml down -v`, and remove the two images.

## Client addresses

Rootless Podman gives every connection to a published port the container's own address as its source. So behind the proxy, `X-Forwarded-For` and the socket's address read the same, and every local client shares one pre-login budget. The server logs an address only when it refuses one. To check how it reads them, send 11 `/admin` WebSocket upgrades with a wrong bearer and one forged `X-Forwarded-For` straight to the server's published port, within a minute. The 11th answers 429, and the log's `pre-login attempt throttled` record carries the `address` counted. The example sets `SOMNIO_TRUST_PROXY=1`, without which the header is ignored.

## When Podman breaks

Ask before stopping the machine: that stops every container in it, the dev database included. After it starts again, run `docker start somnio-pg`.

- `Could not find a working container runtime strategy` from `test:integration`: the run was sandboxed, or the machine stopped, as after a crash or a reboot. Run it with the sandbox disabled. If it still fails and `podman ps` fails too, run `podman machine start`. If `podman ps` works, the machine runs and only its socket on the Mac is gone (`ls -L /var/run/docker.sock` finds no file). Leave the machine running and go through [a relay](#run-the-integration-tests-through-a-relay).
- `ssh: handshake failed: EOF` after the disk filled: `podman machine stop`, then `podman machine start`. `podman system check` lists the damaged images. Remove those this run made, whose names stand in the machine's `overlay-images/images.json`, since `inspect` fails on them. `podman system check --repair` then removes every other damaged image no container uses, so say first which ones it listed. `podman machine ssh 'sudo fstrim -av'` hands the freed blocks back.

### Run the integration tests through a relay

The relay listens on a socket of its own and carries each connection into the machine over `podman machine ssh`. Write it to a scratch directory:

```js
// relay.mjs <socket>
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';

createServer((socket) => {
  const machine = spawn('podman', ['machine', 'ssh', 'podman system dial-stdio'], { stdio: ['pipe', 'pipe', 'ignore'] });
  const end = () => (socket.destroy(), machine.kill());
  socket.pipe(machine.stdin);
  machine.stdout.pipe(socket);
  socket.on('error', end).on('close', end);
  machine.stdin.on('error', end);
  machine.on('error', end).on('exit', () => socket.end());
}).listen(process.argv[2]);
```

Then run this from the repository root as one background task, with the sandbox disabled. The whole suite takes 5 to 12 minutes, and a run cut off early skips the cleanup.

```bash
sock=/tmp/somnio-relay-$$.sock   # a path of its own, since a relay of another session would answer on a shared one
podman ps -aq | sort > <scratch>/before.txt
node <scratch>/relay.mjs $sock & relay=$!
sleep 2; curl -sS --unix-socket $sock http://d/_ping   # expect OK
DOCKER_HOST=unix://$sock TESTCONTAINERS_HOST_OVERRIDE=127.0.0.1 TESTCONTAINERS_RYUK_DISABLED=true \
  npm run test:integration -- --maxWorkers=3 > <scratch>/integration.log 2>&1; echo "exit $?"
kill $relay; rm -f $sock
podman ps -aq | sort | comm -13 <scratch>/before.txt -
```

The last line lists the containers made meanwhile. A test that ran out of time leaves its own behind. Remove one only once `podman inspect` shows the label `org.testcontainers` and a start within this run, `podman logs` shows what this suite does, and no other session runs the suite: its containers look the same.
