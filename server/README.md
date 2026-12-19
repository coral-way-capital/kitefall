# Hosting Kitefall heats

Run a single Node.js 24 process, or Node.js 22.23.4 with built-in `node:sqlite`. Build the browser and the judge from the same checkout.

```sh
npm ci
npm run build
npm run test:server
HOST=127.0.0.1 npm start
```

Open [the local game](http://127.0.0.1:3000/). Open two tabs to try a private heat. The host can also start solo. To rehearse a release without posting new scores, start with `LEADERBOARDS=0` and an empty temporary `DATA_DIR`.

`npm run build:server` generates `server/game.bundle.mjs` from the game's actual simulation, courses, judge and competition clock. Rebuild it on every gameplay change. A production package needs Node, `ws`, the generated bundle, the runtime modules in `server/` and `dist/index.html`. The optional `dist/poster.webp` adds a social preview image. Package the generated `dist/kitefall-sw.js`, `dist/manifest.webmanifest` and the four PNG icons with the page for offline installation. Build tools, Three.js and a browser are unnecessary on the server after packaging.

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `HOST` | `0.0.0.0` | Bind address. Use `127.0.0.1` behind a local proxy. |
| `PORT` | `3000` | Listen port |
| `DATA_DIR` | `data/` under the project root | Persistent, writable directory for SQLite and its journals |
| `DIST_DIR` | `dist/` under the project root | Read-only browser build. Relative overrides resolve from the process working directory. |
| `ALLOWED_ORIGINS` | empty | Comma-separated, exact browser origins including scheme and any nondefault port. When empty, WebSocket Origin must match the HTTP Host. |
| `TRUST_PROXY` | empty | Ignore forwarded addresses unless set. `1` trusts a local loopback proxy. A comma-separated IP list trusts only those direct peers. |
| `MAX_CLIENTS` | `192` | Total concurrent WebSocket connections |
| `MAX_PER_IP` | `24` | Concurrent sockets per effective address |
| `MAX_ROOMS` | `96` | Shared cap for lobbies, active heats and results |
| `LEADERBOARDS` | `1` | Set to `0` to skip new score and replay writes. Existing leaderboards are still readable and withdrawals still work. |
| `WS_COMPRESS` | `1` | Set to `0` to disable WebSocket compression. |

For a reverse proxy, terminate TLS there, proxy upgrades, and keep the backend port private. Preserve the browser's Origin. Set `ALLOWED_ORIGINS` to the public site origins without paths. Only enable proxy trust if the proxy supplies the actual client IP as the last `X-Forwarded-For` entry. Set a WebSocket idle timeout longer than the 15-second heartbeat.

The service handles GET and HEAD for `/`, `/index.html`, `/poster.webp` when present, and `/healthz`. It also serves the installation files `/manifest.webmanifest`, `/kitefall-sw.js`, `/apple-touch-icon.png`, `/icon-192.png`, `/icon-512.png` and `/icon-maskable-512.png` when present. The health response checks HTTP liveness. WebSockets upgrade at `/ws`. The [standalone Caddy site](../deploy/site.caddy) serves those paths directly. You can keep a path alias pointed at the same process by including both origins in `ALLOWED_ORIGINS`. When serving from a subpath, redirect the bare path to its trailing-slash form and strip the prefix on all upstream requests. A browser at `https://example.org/kitefall/` connects to `wss://example.org/kitefall/ws`. No static directory, database file or administrative route is exposed.

Serve only trusted scripts on the game origin. The server [hashes each bundled inline script](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/script-src#unsafe_inline_script) when it loads the browser build. The game uses inline CSS, embedded media and blob downloads. Disable HTML transformations and script injection at the CDN on this path to preserve the script hashes.

Use a private, backed-up volume for `DATA_DIR`. SQLite uses WAL mode. Take a SQLite-aware snapshot, or stop the process before copying the database. Restart to reload the static build. Active rooms and reconnect credentials exist only in this process and are lost on restart.

## Caddy, shared addresses and Cloudflare

For a loopback backend, use `HOST=127.0.0.1`, `TRUST_PROXY=1` and `ALLOWED_ORIGINS=https://example.org,https://www.example.org` with your actual hostnames. Put the following directives inside the matching site. [Caddy's handle_path](https://caddyserver.com/docs/caddyfile/directives/handle_path) removes the prefix from both HTTP requests and WebSocket upgrades.

```caddyfile
redir /kitefall /kitefall/ 308
handle_path /kitefall/* {
    reverse_proxy 127.0.0.1:3000 {
        header_up X-Forwarded-For {client_ip}
        header_up -Cookie
        header_up -Authorization
    }
}
```

Direct clients of Caddy use their socket address by default. A CDN in front of Caddy may group many riders under one edge address. To restore individual addresses, first [authenticate the Cloudflare connection](https://developers.cloudflare.com/fundamentals/reference/http-headers/#trust-visitor-ip-headers) with zone-specific or hostname-specific certificate validation, or use a private tunnel that blocks direct requests. Restrict [Caddy's trusted proxy list](https://caddyserver.com/docs/caddyfile/options#trusted-proxies) to the authenticated ingress. Maintain the [current Cloudflare IP ranges](https://www.cloudflare.com/ips/) for an authenticated public edge. Set `client_ip_headers CF-Connecting-IP` and `trusted_proxies_strict` at Caddy's server level, and ensure any Workers preserve the intended visitor identity. Review the effect of global proxy settings on other sites first.

The [header override](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy#headers) above forwards only the client address resolved by Caddy. Kitefall ignores raw `CF-Connecting-IP` and every entry to the left of the final forwarded address. If the edge trust configuration is unavailable, keep the shared proxy address. The default limit permits four full heats from one shared address. A larger campus or edge can set `MAX_PER_IP=48` while retaining the global cap of 192. Connection and join attempts have separate per-address limits, each allowing a burst of twice the address cap and refilling at two per second.

## Competition and recovery

The [wire contract](./protocol.ts) describes the JSON messages. Version 2 adds the bar axis to the input stream and sends the full rig state to spectators. Refresh older clients before joining. The server and client both quantize `sheet` from −1 through +1 to signed steps of 1/15. An omitted axis is neutral. The value occupies the five high bits of the input flags, keeping replay storage at 18 bytes per simulation tick before compression. Every rider uses the same spot preset, assisted kite and balanced trim. Transitions, edge load, slack, reach, catches and lost bars are reconstructed entirely from inputs.

The game clock on the server is monotonic. Timestamps sent to the browser are Unix milliseconds.

- A `quick` request joins an open public lobby for the selected spot and discipline. With two connected riders the host gets five seconds before automatic countdown. A private `create` room is reachable by six-character code and stays off the browse list. Anyone holding the code may join before countdown, up to six riders. The host can start either type of heat manually with one or more riders.
- Each countdown takes three seconds. The simulation advances at 60 Hz and delivers snapshots at 15 Hz. The browser predicts its own motion immediately. The server judges inputs 200 ms behind the wall clock. Batches carry 1–18 consecutive controls, beginning at tick 1. The first accepted input for a tick wins. Late samples are ignored. Up to 12 future ticks are accepted, capped at 60 beyond the last judged step. Missing samples repeat the previous control for 12 steps, then use neutral controls.
- Only controls influence scoring. Clients cannot send transforms, elapsed times, gates or points. The same assisted simulation and spot-specific kite apply to every rider. A jump underway at the horn can finish. Server simulation limits score tampering, while anonymous aliases and automated input remain possible.
- If a host disconnects, control passes to another connected rider. A disconnected seat is recoverable for 20 seconds while its round still exists. Resume rotates the private token, replaces any old connection and sends only that rider's accepted input history. A rider can request a fresh history every two seconds. Leaving forfeits an unfinished ride. A regular rematch begins when all connected riders vote for it and drops disconnected seats. Idle lobbies expire after 15 minutes and results after 10 minutes.

## Triple Crown

Set `series: true` on a private `create` request to host a three-event competition for one to six riders. Everyone joins with the same code before the first countdown. The selected discipline goes first, then the series cycles through Big Air, Freestyle and Kitecross until each has run once at the same spot. For example, starting with Freestyle puts Kitecross second and Big Air last.

Each heat uses the regular judge, rankings and replay preferences. First through sixth place earn **10, 7, 5, 3, 2 and 1** points. Ties share a place, so two winners each earn 10 and the next rider earns 5 for third. A DNF or a zero score earns no points. An unattended Kitecross ride counts as a DNF.

Before each `results` message, the server sends all riders an updated `room.series` with the event order, current stage and cumulative points by rider ID. After the third event, `champions` lists everyone tied for the highest positive total. It is empty if no rider qualifies. Withdrawing before completing the final heat forfeits the title. A verified finish still counts if a rider leaves while others finish.

The 20-second reconnect window covers the first countdown, even if a replacement host starts the series. Between events everyone votes `rematch` to advance. The room waits for disconnected riders to recover their seats and points until their reconnect windows expire. Leaving explicitly releases that vote immediately. A unanimous vote after the final starts a fresh series at the same spot, resets points and keeps the room's round number increasing. Only individual heat results go to the persistent rankings. Tournament standings stay in the room.

## Rankings and privacy

Weekly rankings roll over on Monday at 00:00 UTC. The featured Cup rotates through the twelve combinations of discipline and location. Both public and private heats can qualify, including solo starts. A rider must participate and be connected when the server verifies a positive score or valid race time. Riders who complete the course can leave while other racers finish. Ties share a place. The fastest penalized time wins Kitecross.

The server keeps one personal best per profile, period, spot and discipline, with up to 500 entries per board. The first 20 are visible. Previous weeks become unavailable at rollover and are purged on the next qualifying write. All-time entries remain until displaced. Stored standings include a hash of an opaque browser profile, display name, kit, result, peak height, best trick and date. Names are public and need not be unique. Clearing browser storage can break access to a profile. Keep profile and seat tokens private.

Replay publication is opt-in on joining. A consenting new personal best on a visible board may include a public replay ID. Its recording contains in-game controls, up to 180 KiB per board entry. A better score replaces that board's replay using the new attempt's consent. Dropping out of the visible top 20 removes that board's recording. A change to the server gameplay bundle invalidates previous recordings. An `unshare` request with the profile token withdraws that profile's replays and switches off sharing for its live seats. The score remains. Copies already downloaded by others cannot be recalled.

Connection addresses are held in memory for admission and rate limiting. Inactive entries age out after two minutes plus a heartbeat. The application has no analytics service, text chat, accounts or third-party tracker. A reverse proxy may have separate access logs.

Inbound JSON messages are capped at 8 KiB. Per-connection token buckets permit 90 messages per second and five non-input commands per second, with short bursts. Replay reads are limited to one every 1.5 seconds. The server skips live frames for lagging connections and terminates a connection with more than 2 MiB queued.
