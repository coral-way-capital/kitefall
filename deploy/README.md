# Deploying Kitefall

Run one judge per leaderboard database. This example uses a Linux host with Node.js 22.23.4 or 24, systemd and Caddy. The service runs as a restricted dynamic user and binds to loopback. The Caddy snippet accepts browser requests under `/kitefall/` and strips that prefix upstream.

## Build and check

Start in a clean checkout. Use the commands below on a Linux builder with npm, Chromium, GNU tar and Playwright.

```sh
npm ci
npm run build
npm test
npm run test:server
npm run test:browser
npm run test:features
npm run test:online
npm run test:series
npm run pack:server
```

The last command prints the archive location and SHA-256 digest. The archive contains the standalone game, social preview, compiled judge, runtime modules, `ws` and deployment templates. A new directory is created under `.stage/` for each run. Verify the digest after copying the archive to the host.

## Install the service

1. Extract the verified archive into a new root-owned directory under `/opt/kitefall/releases/`. Keep all release files readable by the dynamic service user. Point `/opt/kitefall/current` at the selected directory.
2. Copy [kitefall.service](kitefall.service) to `/etc/systemd/system/kitefall.service`. Create `/etc/kitefall.env` with mode 0600 and replace the example domains below. The port must match the proxy.
3. Check the unit with `systemd-analyze verify /etc/systemd/system/kitefall.service`. Run `systemctl daemon-reload`, then `systemctl start kitefall`. Verify `curl -fsS http://127.0.0.1:3000/healthz` and compare the served HTML and poster to the release files.
4. Copy [route.caddy](route.caddy) into a separate file such as `/etc/caddy/kitefall.route`. Back up the active Caddyfile. Import the snippet inside the existing HTTPS site block. Keep the backend private. Preserve WebSocket upgrades and the original Origin. Caddy removes cookies and Authorization from upstream requests.
5. Validate the candidate Caddyfile with `caddy validate --config /path/to/candidate --adapter caddyfile` before installing it. Reload Caddy, check the existing site, and compare `https://example.org/kitefall/` with the release. Verify `/kitefall/healthz`, `/kitefall/poster.webp` and a two-rider countdown through the public network. Enable the game at boot with `systemctl enable kitefall` after the checks pass.

Example `/etc/kitefall.env` for a single site with a small shared server

```ini
HOST=127.0.0.1
PORT=3000
ALLOWED_ORIGINS=https://example.org,https://www.example.org
MAX_CLIENTS=96
MAX_ROOMS=64
MAX_PER_IP=24
```

A proxy smoke test uses a private room and exits during play without entering scores. Keep the trailing slash in the address.

```sh
KITEFALL_SMOKE_URL=https://example.org/kitefall/ npm run test:online
TRIPLE_CROWN=1 KITEFALL_SMOKE_URL=https://example.org/kitefall/ npm run test:online
```

See [server configuration](../server/README.md) for address sharing, trusted proxies, replay storage, SQLite and content security policy. Disable CDN HTML rewriting on the game path. Never put a rider’s private profile or seat token into an invite or log.

## Upgrade and rollback

Keep the previous release and Caddyfile. Schedule a change between heats because the live lobby state is in memory. Before a schema change, make and verify a SQLite-aware backup of the database in `/var/lib/kitefall`. The database and its WAL files remain outside the release directory.

Switch the `current` symlink atomically, restart only `kitefall.service` and repeat the local and public checks. If the release fails, return the symlink to the last working directory and restart the service. For a routing failure, validate and restore the backed-up Caddyfile and reload Caddy. Check for intervening administrator changes before restoring configuration. Retain the current leaderboard data during a normal code rollback. If a schema migration requires restoration, stop the game, preserve the failed state and recover from a compatible verified backup.
