# Deploying Kitefall

Run one judge per leaderboard database. This example uses a Linux host with Node.js 22.23.4 or 24, systemd and Caddy. The service runs as a restricted dynamic user and binds to loopback. Use [site.caddy](site.caddy) to serve the game at the root of a dedicated hostname. You can also keep a [path alias](route.caddy) under `/kitefall/` on an existing site. Both routes use the same game process, heats and database.

## Build and check

Start in a clean checkout. Use the commands below on a Linux builder with npm, Chromium, GNU tar and Playwright.

```sh
npm ci
npm run build
npm test
npm run test:server
npm run test:browser
npm run test:features
npm run test:mobile
npm run test:touch
npm run test:share
npm run test:install
npm run test:transfer
npm run test:audio
npm run test:online
MOBILE_PEER=1 npm run test:online
npm run test:series
npm run pack:server
```

The last command prints the archive location and SHA-256 digest. The archive contains the standalone game, manifest, app icons, service worker, social preview, compiled judge, runtime modules, `ws` and deployment templates. A new directory is created under `.stage/` for each run. Verify the digest after copying the archive to the host.

## Install the service

1. Extract the verified archive into a new root-owned directory under `/opt/kitefall/releases/`. Keep all release files readable by the dynamic service user. Point `/opt/kitefall/current` at the selected directory.
2. Copy [kitefall.service](kitefall.service) to `/etc/systemd/system/kitefall.service`. Create `/etc/kitefall.env` with mode 0600 and replace the example domains below. The port must match the proxy.
3. Check the unit with `systemd-analyze verify /etc/systemd/system/kitefall.service`. Run `systemctl daemon-reload`, then `systemctl start kitefall`. Verify `curl -fsS http://127.0.0.1:3000/healthz` and compare the served HTML and poster to the release files.
4. Back up the active Caddyfile. Set the game hostname in [site.caddy](site.caddy) and import that file at the top level. Point the hostname to the HTTPS frontend in DNS. Optionally import [route.caddy](route.caddy) inside the existing site's block. Keep the backend private. Both examples preserve WebSocket upgrades and the original Origin and strip cookies and Authorization upstream.
5. Validate the candidate Caddyfile with `caddy validate --config /path/to/candidate --adapter caddyfile` before installing it. Reload Caddy, check the existing site and compare `https://kitefall.example.org/` with the release. Verify `/healthz`, `/poster.webp` and a two-rider countdown through the public network. Repeat at any path alias. Enable the game at boot with `systemctl enable kitefall` after the checks pass.

Example `/etc/kitefall.env` for a game hostname and an optional parent site alias. Keep only origins serving the game.

```ini
HOST=127.0.0.1
PORT=3000
ALLOWED_ORIGINS=https://kitefall.example.org,https://example.org
MAX_CLIENTS=96
MAX_ROOMS=64
MAX_PER_IP=24
```

A proxy smoke test uses a private room and exits during play without entering scores. Keep the trailing slash in the address.

```sh
KITEFALL_SMOKE_URL=https://kitefall.example.org/ npm run test:online
TRIPLE_CROWN=1 KITEFALL_SMOKE_URL=https://kitefall.example.org/ npm run test:online
# If the parent site also serves the game, invite a rider across origins.
KITEFALL_SMOKE_URL=https://example.org/kitefall/ KITEFALL_INVITE_URL=https://kitefall.example.org/ npm run test:online
```

With a new hostname, players can bring solo records across via **Records → Transfer progress**. Keep the earlier site available so players can export local saves and withdraw shared replays from the browser profile that submitted them. For an independent deployment, update the public address in [links.ts](../src/online/links.ts), the canonical link and preview metadata in [index.html](../index.html) and the address tests in [kit.test.ts](../tests/kit.test.ts) and [features.mjs](../tests/features.mjs).

See [server configuration](../server/README.md) for address sharing, trusted proxies, replay storage, SQLite and content security policy. Disable CDN HTML rewriting on the game path. Never put a rider’s private profile or seat token into an invite or log.

## Phone installation and offline play

Serve the contents of `dist/` as one release over HTTPS. The generated `kitefall-sw.js` is scoped to the directory of the game. Serve it as JavaScript and `manifest.webmanifest` as `application/manifest+json`. Verify the four PNGs named in `dist/` at every public path. Keep HTTP validators, `no-cache` and `no-transform` for these files and the game. Rewriting the HTML or returning a mixture of releases can break offline installation.

With a fresh browser profile, open Settings and look for **Solo play ready offline**. Check that `?play=learn` and `?trick=mega` work after disconnecting. Reconnect to check a private room. The service worker caches only the six files needed for solo play. It sends no game credentials and stores no invitation URLs or rankings. A page already on the water can finish its ride during an update. Settings on the home menu offers a reload when a newer build finishes installing.

## Upgrade and rollback

Keep the previous release and Caddyfile. Schedule a change between heats because the live lobby state is in memory. Before a schema change, make and verify a SQLite-aware backup of the database in `/var/lib/kitefall`. The database and its WAL files remain outside the release directory.

Switch the `current` symlink atomically, restart only `kitefall.service` and repeat the local and public checks. If the release fails, return the symlink to the last working directory and restart the service. For a routing failure, validate and restore the backed-up Caddyfile and reload Caddy. Check for intervening administrator changes before restoring configuration. Retain the current leaderboard data during a normal code rollback. If a schema migration requires restoration, stop the game, preserve the failed state and recover from a compatible verified backup.
