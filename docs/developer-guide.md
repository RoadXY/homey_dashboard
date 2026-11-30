# Simple Dashboard – Developer Guide

This is the technical reference for maintaining and extending the Simple Dashboard. The [User Guide](user-guide.md) covers the dashboard from the user's side. Rules for AI coding assistants are in [CLAUDE.md](../CLAUDE.md).

This guide describes the code on `main`. Approved but unbuilt items are marked in section 15.

## 1. Architecture

| Path | What it is |
|---|---|
| `docker/` | The dashboard: a Fastify server (`src/server`) and a React client (`src/client`), built with Vite. The only runtime that serves the website. |
| `homey-app/` | The companion Homey Pro app (SDK 3, TypeScript): Flow cards, a dashboard device driver and a typed API client. No second frontend. |
| `docs/` | Documentation and the API contract `docs/api/openapi.yaml` (Swagger UI in `docs/api/index.html`, published to GitHub Pages). |
| `.github/workflows/` | CI for the dashboard, the Homey app and the API docs. |

Data flow:

- The browser talks only to the dashboard server. It never talks to Homey.
- The server talks to Homey Pro on the local network with `homey-api`. Homey's realtime API feeds changes into the server, which forwards them to browsers over Server-Sent Events (SSE) at `GET /api/events`.
- External systems call `/api/v1/...` with a managed Bearer token.

Server modules (`docker/src/server`):

| Module | Responsibility |
|---|---|
| `index.ts` | Fastify app, all HTTP routes, settings session, SSE, static files and the SPA fallback. |
| `homey.ts`, `homey-connection.ts` | Homey connection, catalogues, reads, Quick Action execution, realtime subscriptions. |
| `notifications.ts`, `notification-conditions.ts` | Blockly notification configuration, condition evaluation, schedules and durations. |
| `notifications-api.ts` | Storage and lifecycle of API notifications only. |
| `camera-popup.ts`, `image-popup.ts`, `cameras.ts` | Popup state and Homey camera access. |
| `settings.ts`, `quick-actions.ts`, `measurement-tiles.ts`, `weather.ts`, `weather-settings.ts` | Persisted settings and dashboard values. |
| `bearer-tokens.ts`, `mdns.ts` | Managed API tokens (stored as hashes); DNS-SD advertisement on the LAN. |

Client (`docker/src/client`): `main.tsx` holds the dashboard and settings UI and the `useDropdown` hook. Popups are in `camera-popup.tsx` and `image-popup.tsx`. `notification-condition-blockly.ts` converts blocks to JSON.

Homey app (`homey-app/`):

- `app.ts`: lifecycle and Flow card listeners. Cards are defined in `.homeycompose/flow/`.
- `api.ts`: the app's own handlers (`getNotifications`, `deleteNotification`), declared in `app.json`.
- `drivers/dashboard/`: one device per dashboard. Pairing asks for host, port and a managed token. Discovery uses mDNS `_simple-dashboard._tcp`.
- `lib/dashboard-api/`: typed client and `schema.ts`, generated from `api/openapi.yaml`.
- `.homeycompose/` is the source of `app.json`, which is generated. Edit the source.

## 2. Local development and checks

Node.js 24 (`engines`: `>=24 <27`) and Docker are required.

Dashboard, run from `docker/`:

| Command | What it does |
|---|---|
| `npm ci` | Installs dependencies from the lockfile. |
| `npm run dev` | Runs the API (`tsx watch`) and the Vite dev server together. |
| `npm run build` | `vite build`, then compiles the server to `dist/`. |
| `npm start` | Runs `dist/server/index.js`. |
| `npm run typecheck` | `tsc -b --pretty` over the project. |
| `npm test` | Runs the Vitest suite once. |

Local Compose, from the repository root: `docker compose -f docker/compose.yaml up --build`. It uses project `simple_dashboard_dev`, mounts the source and disables mDNS.

Homey app, run from `homey-app/`:

| Command | What it does |
|---|---|
| `npm ci` | Installs dependencies. |
| `npm run build` | Runs `tsc`. |
| `npm run lint` | ESLint, excluding the generated `schema.ts`. |
| `npm run generate:api` | Regenerates `lib/dashboard-api/schema.ts` from `api/openapi.yaml`. |
| `npx homey app validate --level verified` | Validates the manifest, as CI does. |
| `npx homey app install` | Installs on your Homey Pro with the Homey CLI (needs `homey login`). |

## 3. Runtime configuration

Real values go in the private root `.env`, which is never committed. `.env.example` is the template. The `.env` file is optional: values can also come from the environment of the stack (for example Portainer environment variables). `SETTINGS_PIN` is passed through from that environment.

| Variable | Default | Purpose |
|---|---|---|
| `DATA_DIR` | `<working directory>/data` | Persistent data directory. Production uses `/app/data`. |
| `HOST` | `0.0.0.0` | Listen address. |
| `PORT` | `3000` in code | Listen port. Production sets `${DASHBOARD_PORT:-5173}`. The health check uses it. |
| `SETTINGS_PIN` | `12345` | PIN for the settings. When unset, the default `12345` applies and the PIN screen shows a hint. Set it in production. |
| `MDNS_ENABLED` | enabled | `false` disables the DNS-SD advertisement. Production host mode defaults to `true`; development and bridge mode to `false`. |
| `NODE_ENV` | set by Compose | `development` or `production`. |
| `DASHBOARD_PORT` | `5173` | Compose only: host port (and listen port in host mode). |

- Homey is configured in **Settings > General > Homey connection**, not in `.env`.

The Homey API token needs the `homey.logic.readonly` scope to read Logic variables; without it the Logic endpoint returns an error. The Homey address and token are saved in `DATA_DIR/homey-connection.json` (mode `0600`). The browser receives the address and whether a token is set, never the token. The connection state is one of `not-connected`, `connecting`, `online` or `offline`. Concurrent callers share one connection attempt, and a later request can reconnect. Homey being offline does not stop the process.

## 4. Persistent data

In production everything persistent is in the Docker volume `dashboard_data` (named `simple_dashboard_dashboard_data` on the server), mounted at `/app/data`.

| File or directory | Contents |
|---|---|
| `settings.json` | Language, date format, time format, first weekday, notification timeout, dashboard name. |
| `installation.json` | Stable installation UUID and the mDNS name. Created on first start. |
| `homey-connection.json` | Homey address and API token (mode `0600`). |
| `dashboard-actions.json` | The eight Quick Action definitions. |
| `notifications.json`, `notifications.deleted.json` | Overrides of the default Blockly notifications; IDs of removed defaults. |
| `api-notifications.json` | API notifications (separate store). |
| `measurement-tiles.json` | Tile count (2, 4 or 6) and the six tile definitions. |
| `weather-settings.json`, `weather/condition.json` | Weather sources and icon settings; the last valid condition. |
| `bearer-tokens/tokens.json` | Token records: name, creation time, last four characters, SHA-256 hash. |
| `settings-session.key` | 48 random bytes that sign the settings cookie (mode `0600`). |
| `locales/` | Language registry and dictionaries (section 10). |

- Every write goes through `writeFileAtomic` (`docker/src/server/atomic-file.ts`): the data goes to a temporary file, is flushed to disk, and then replaces the file with `rename`. Never write a data file directly.
- Popups and their images are in memory only. Blockly duration and timeout timers are in memory only.
- Back up the volume before destructive maintenance. An image rebuild is not a backup.
- On the first start after the token rename, `weather/tokens.json` is copied to `bearer-tokens/tokens.json`. The old file is kept.

## 5. Health and status

| Endpoint | Meaning |
|---|---|
| `GET /api/health/live`, `/api/health/ready` | The process responds (ready). Neither checks Homey. The Docker `HEALTHCHECK` uses `/api/health/ready`. |
| `GET /api/health` | Backwards-compatible aggregate with the Homey state as information. |
| `GET /api/homey/status` | Homey connection snapshot. |
| `GET /api/system/status` | Homey state and language, version, uptime, memory and data-volume storage. |

A healthy container does not prove Homey is reachable. Check `/api/homey/status` separately.

## 6. HTTP API

The contract is [`docs/api/openapi.yaml`](api/openapi.yaml), served with Swagger UI at `/api-docs/` on the running dashboard.

| Group | Routes (examples) | Auth |
|---|---|---|
| Health and status | `/api/health*`, `/api/homey/status`, `/api/system/status`, `/api/settings/language` (language and timeout only) | none |
| Locales | `/api/locales/registry`, `/api/locales/:file` | none |
| Settings session | `POST /api/settings/unlock`, `GET /api/settings/session`, `POST /api/settings/session/refresh`, `POST /api/settings/logout` | PIN |
| Settings | `/api/settings/general`, `/homey-connection*`, `/dashboard-actions`, `/quick-action-catalog`, `/notifications`, `/measurement-tiles`, `/weather*`, `/bearer-tokens*` | Settings session |
| Dashboard reads | `/api/dashboard/quick-actions`, `/quick-action-status`, `/measurement-tiles`, `/weather-values`, `/api/weather`, `/api/notifications` | none |
| Actions and Homey reads | `POST /api/homey/quick-actions/:id/execute`, `/api/homey/readings`, `/logic`, `/inventory` | none |
| Troubleshooting | `/api/troubleshooting/cameras*`, `/api/troubleshooting/videos/:videoId/*` | Settings session |
| Events | `GET /api/events` (SSE) | none |
| Popup display | `POST /api/camera-popup/dismiss`, `/offer`, `/keep-alive`; `POST /api/image-popup/dismiss`; `GET /api/image-popup/image?id=` | none; only the active popup |
| External v1 | `/api/v1/weather/conditions`, `/api/v1/notifications`, `/api/v1/camera-popup`, `/api/v1/image-popup` | Bearer token; `GET /api/v1/weather/conditions` is public |

### Authentication

- **Managed Bearer tokens** are created and revoked in **Settings > General > Integration tokens** (Dutch UI: *Integratietokens*). A token is shown once and stored as a SHA-256 hash, compared in constant time. Revocation is immediate. One valid token authorizes every `/api/v1` route; there are no per-route scopes yet.
- **Settings session.** `POST /api/settings/unlock` with `{"pin": "..."}` sets the signed cookie `homey_settings` (`HttpOnly`, `SameSite=Strict`, `Path=/`). It expires after 30 minutes without activity; the client refreshes it with `POST /api/settings/session/refresh` and the header `x-settings-activity: 1`. Logout clears it.
- Camera routes under `/api/troubleshooting/` require the settings session, because camera data is private.

Error bodies are JSON with an `error` string. Dashboard messages are produced by `docker/src/server/messages.ts` in Dutch or English, following the dashboard language (see the localization section). Integration API messages under `/api/v1` stay in English.

### Weather condition

`POST /api/v1/weather/conditions` with `{"condition":"cloudy"}` and a Bearer token stores the current condition. Valid codes: `sunny`, `mostly_sunny`, `partly_cloudy`, `cloudy`, `overcast`, `fog`, `drizzle`, `rain`, `heavy_rain`, `showers`, `thunderstorm`, `hail`, `snow`, `snow_showers`, `sleet`, `windy`. The last value stays until replaced; there is no time-to-live.

## 7. Realtime updates

`GET /api/events` is an SSE stream that `EventSource` reconnects automatically. The first event is `ready`, followed by any active popup.

| Event | Data |
|---|---|
| `ready` | `{ homey, connectedAt }` |
| `homey-update`, `homey-connected`, `homey-disconnected` | Homey realtime payload or connection state |
| `settings-updated` | `{ section, updatedAt }` |
| `notifications-updated` | `{ updatedAt }`. Sent on API notification changes and expiry; no content. |
| `camera-popup`, `image-popup` | Popup `{ id, title, sound, shownAt, expiresAt, ... }` |
| `camera-popup-closed`, `image-popup-closed` | `{ id, reason, closedAt }`; reason is `api`, `dismissed`, `expired` or `replaced` |

A comment heartbeat goes out every 20 seconds. On the Homey side the server subscribes to the Devices and Logic realtime managers for the dashboard's device IDs, and listens to Logic variable create, update and delete events. A watchdog checks the managers every 15 seconds and restores subscriptions. Browsers debounce refreshes by 150 ms and refetch the snapshot.

`settings-updated` is sent after a successful save, with `section` `general` (General and Homey connection), `quick-actions` (Quick Actions) or `weather` (weather). Notification and measurement-tile saves also send `quick-actions` (see section 15). Clients refresh on any value.

## 8. Popups

Both popup types follow the same rules:

- **One at a time.** A camera popup replaces an open image popup, and the reverse. The replaced popup closes with reason `replaced`.
- **Input.** Unknown fields are rejected. `title` is 1 to 120 characters. `expiresAt` is optional, must include a timezone, must be in the future and at most 24 hours ahead. `sound` is `doorbell`, `alert` or `chime` (files in `docker/public/sounds`).
- **Expiry** closes the popup with reason `expired`. Timers are `unref`'d.
- **State** is in memory. A reloaded dashboard receives the active popup on connect; a container restart clears it.

**Camera popup** (`POST /api/v1/camera-popup`, body `{ title, deviceId, expiresAt?, sound? }`, `deviceId` = Homey device UUID):

- The camera must be available (409 otherwise) and have live video (400 for snapshot-only devices). The name comes from Homey.
- Snapshots use Homey's public `ManagerImages`. Live video uses `ManagerVideos.videoOffer` and `videoKeepAlive`. Homey's built-in go2rtc repackages the stream as WebRTC without transcoding, so the browser must support the codec. The backend only signals; media goes directly from Homey to the browser. Homey's go2rtc listens on port 8555 (UDP, TCP fallback); this repository does not configure that port.
- `ManagerVideos` is private in Homey's API and may change with a firmware update. `getVideoUrl` is deliberately not used, because it returns the camera's raw stream URL.
- The browser asks for an offer only for the active popup, sends a keep-alive about every 5 seconds and retries with backoff.
- The backend path was verified on a Homey Pro 2023. Playback in the tablet browser is not yet confirmed (section 15). Diagnostics are at `/troubleshooting/camera/`: plain HTML and English, with no build step.

**Image popup** (`POST /api/v1/image-popup`, body `{ title, contentType, image, expiresAt?, sound? }`):

- `image` is plain base64 without a `data:` prefix. `contentType` is `image/jpeg`, `image/png`, `image/gif` or `image/webp`, and the bytes must match its signature. The route accepts a 6 MB body; the decoded image is limited to 4 MB.
- The image stays in memory. The client loads it from `GET /api/image-popup/image?id=...` with `Cache-Control: no-store`. The id must match the active popup.
- `DELETE /api/v1/image-popup` closes it with reason `api`.

## 9. Notifications

There are three producers with separate ownership:

1. **Blockly notifications** are edited in Settings > Notifications and evaluated by `notifications.ts`. Defaults ship in `docker/config/notifications/`; user changes are saved to `DATA_DIR/notifications.json` and applied on top.
2. **API notifications** are managed only through `/api/v1/notifications` (GET, POST, PATCH, DELETE), stored in `DATA_DIR/api-notifications.json` by `notifications-api.ts`. Writes are queued and atomic. The expiry monitor removes expired items. Changing a non-API notification returns 403. Titles are at most 120 characters and messages 2,000. Severity is `critical`, `warning` or `info`. The internal `source: "api"` marker is never returned.
3. **System notifications** are generated by the dashboard, for example Quick Action errors. The General timeout applies only to these.

The dashboard merges these for display only; that does not transfer ownership. Do not import API storage or expiry logic into Blockly code, or move Blockly lifecycle into `notifications-api.ts`.

### Blockly condition model

- Only `schemaVersion: 1` is accepted. The JSON Schema is [`docs/04-configuratie/schemas/notification-v1.schema.json`](04-configuratie/schemas/notification-v1.schema.json).
- A notification has metadata (stable `id`, `title`, `message`, `severity`, `enabled`, optional `testOnly` and `timeoutMs`) and one `condition` tree.
- Nodes: comparison (source, operator, value), `and`/`or` (non-empty `conditions`), `not`, `duration` (`durationMs`, stable block id), `schedule` (weekdays 0 to 6, Sunday = 0, local start and end time, overnight allowed, optional IANA time zone).
- Sources are a device capability (device ID and capability ID) or a Logic variable (variable ID). Names are display text only.
- Limits: 12 levels and 100 nodes per notification. `lessThan` and `greaterThan` apply only to numeric sources.
- The backend is the only evaluator. The browser converts blocks to JSON and never evaluates conditions.
- A `duration` node is a gate: its child must stay true for the set time. It is not a display timeout.

### Visibility timeout

- The editor has two root blocks: *Generate notification* (no timeout) and *Generate notification with timeout*. The timeout block offers exactly 1, 2, 5, 15 and 30 minutes and 1, 2, 4, 8, 12 and 24 hours. It has no "never" option.
- The timer starts at the first trigger. The notification stays visible until the timer ends, even if its condition turns false.
- Reactivation during the timer does not restart or extend it.
- The value is stored as `timeoutMs`. Notifications without it keep their current lifecycle. The timer is in memory only.

## 10. Design system, theming and localization

### Colour and tokens

Components never contain colour values. They use tokens defined at the top of `:root` in `docker/src/client/style.css`, and a theme changes token values only.

| Family | Tokens | Used for |
|---|---|---|
| success | `--color-success-*` | OK states, enabled toggles, live camera indicator |
| danger | `--color-danger-*` | Errors, destructive actions, critical severity |
| warning | `--color-warning-*` | Warnings, detected values, incomplete setups, warning severity |
| info | `--color-info-*` | Neutral notes, info severity |
| accent | `--color-accent-*` | Primary actions, active navigation, focus and selection |
| neutral | `--color-neutral-solid` | Idle indicators |
| overlay | `--color-overlay-backdrop` | Popup backdrop |

`solid` is for fills and icons; `text`, `background` and `border` are for tinted surfaces. Other tokens: `--settings-*` (surfaces, text, controls, menus, shadows), `--shape-radius-button` (8px), `--shape-radius-pill` (999px), `--shape-pill-*`, and `--ui-color-scheme` (`dark`, for native controls).

- Every button uses `--shape-radius-button`, including dropdown triggers. Save and Cancel keep the form-control radius.
- Every status label is a pill. The shared pill rules are at the end of `style.css`. Add new labels to that selector list.
- Add `settings-interactive` to the real interactive element (and `settings-interactive--text` to text fields).
- Every dropdown uses `useDropdown(open, getContainer, onDismiss)` from `main.tsx`. It closes on an outside press and on Escape, and scrolls the selected option into view. Do not add separate listeners.

Limits: only the dark theme exists. A theme switcher, stored preference and light theme are not implemented. Brand artwork, weather icon colours and severity tokens are intentional exceptions. The standard weather icon pack (`animated`) has its own renderer in `WeatherIcon`; change the other packs in `WeatherIconArtwork`, scoped to their classes, and keep the pack registry in `src/shared/weather-icons.ts`. More than 100 lines in `style.css` outside `:root` still contain literal colours; move them into tokens when you change those rules.

### Localization

- Text comes from `docker/src/client/i18n.ts`, a small custom module (not i18next). Dictionaries are `locales/en.json` and `nl.json`. Every key must exist in both with the same placeholders. Use `t()`.
- Runtime files are in `DATA_DIR/locales/`. On start, missing files are copied from the image and existing dictionaries get any new keys, keeping existing values. `languages.json` lists `id`, `label`, `file` and `homeyCodes`; `fallback` is `en`.
- **Automatic** maps the Homey language to a registered locale, otherwise uses `en`. A manual choice overrides it and is stored in `settings.json`.
- To add a language, add its dictionary and registry entry to `DATA_DIR/locales/` and restart the container. See `docker/src/client/locales/README.txt`.
- Exceptions: the troubleshooting pages are English only, and Blockly's built-in menus follow Dutch or English. Technical identifiers stay in English. Homey names are shown unchanged.

## 11. Security

- The repository is public. Never commit `.env`, tokens, PINs, the session key, real addresses or host names. Use placeholders such as `<server-ip>`, `<server-user>` and `<server-alias>`.
- The Homey token stays on the server. Homey's image URLs (`/api/image/<id>`) are unauthenticated, so the backend proxies them and never hands them to the browser.
- The settings cookie is HMAC-SHA256 signed with a 30-minute sliding expiry. It has no `Secure` attribute because the LAN installation uses plain HTTP. Add `Secure` before exposing the settings over HTTPS.
- Known gap: the PIN endpoint has no rate limiting.
- Bearer tokens: 32 random bytes with the `hdy_` prefix, stored as SHA-256 hashes.
- Do not log API keys, Bearer tokens, `Authorization` headers, PINs or the session key.

## 12. Deployment and server operations

### Compose files (`docker/`)

| File | Use |
|---|---|
| `compose.yaml` | Development. Project `simple_dashboard_dev`, dev server, source mounted, port 5173 published. |
| `compose.prod.yaml` | Production, recommended. Project `simple_dashboard`, `network_mode: host`, `PORT=${DASHBOARD_PORT:-5173}`, volume `dashboard_data`, mDNS on by default. |
| `compose.prod.bridge.yaml` | Alternative with a bridge network and a published port. mDNS is off, because bridge networks do not forward multicast. Never combine with `compose.prod.yaml`. |

All three read `../.env` when it exists (`required: false`) and build with context `docker/`. Portainer can deploy `compose.prod.yaml` directly from the repository (Repository method, Compose path `docker/compose.prod.yaml`). The production project name is fixed to `simple_dashboard`, which keeps the existing volume.

### Image

`docker/Dockerfile` has two stages on Node 24 (Bookworm slim). The build stage runs `npm run build`. The runtime stage installs production dependencies, copies `dist/`, `config/` and the default locales, runs as `node`, and uses `/api/health/ready` as its health check.

### Update script

On the Ubuntu server, `~/bin/simple-dashboard-update.sh <branch>` updates the dashboard in `/opt/simple-dashboard`. The branch argument is required, for example `~/bin/simple-dashboard-update.sh main`. The script checks out and pulls that branch, validates the production Compose configuration, rebuilds and restarts the `dashboard` service with `docker/compose.prod.yaml`, and then checks container status, `/api/health`, `/api-docs/` and `/api-docs/openapi.yaml`, and `/api/homey/status`.

A reference copy is in `docker/scripts/simple-dashboard-update.sh`. The copy in `~/bin` on the server must match it. Change both, and document any change to its steps here. The production environment file is `/opt/simple-dashboard/.env`. It is not in Git or in the build context. Do not copy, print or delete it.

### Branch policy

- `main` is the only long-lived branch. Feature work uses `feature/<topic>` branches, merged into `main` when finished.
- Feature branches may be deployed for testing. Afterwards return the server to `main` with the update script.

### Server access

SSH is key-based. Use placeholders in every document.

1. Create a dedicated key on the workstation: `ssh-keygen -t ed25519 -f ~/.ssh/<key-name> -C "<key-comment>"`.
2. Install only the public key (`<key-name>.pub`) in `~/.ssh/authorized_keys` for `<server-user>` on `<server-ip>`.
3. Add to `~/.ssh/config`:

```
Host ubuntu-server
    HostName <server-ip>
    User <server-user>
    IdentityFile ~/.ssh/<key-name>
```

4. Test with `ssh ubuntu-server "whoami && uptime"`.

Never copy the private key into the repository or a chat. Remove the public key from the server when the workstation is no longer used.

### GitHub Pages

`pages.yml` publishes `docs/api/` on pushes to `main`. The owner enables it once under Settings > Pages > Source: GitHub Actions. "Try it out" there may not reach a LAN dashboard; use `/api-docs/` on the dashboard for live tests.

## 13. Testing and CI

- Vitest (`npm test` in `docker/`) covers the server modules `bearer-tokens`, `camera-popup`, `cameras`, `image-popup`, `mdns`, `measurement-tiles`, `messages`, `notification-conditions`, `notifications`, `notifications-api`, `notifications-validation` and `weather-settings`; shared `weather-icons`; and client `notification-condition-blockly`.
- Type checks: `npm run typecheck` in `docker/`; `npx tsc --noEmit` and `npm run lint` in `homey-app/`.
- `ci.yml`: `npm ci`, typecheck, tests, Redocly lint of `docs/api/openapi.yaml`, build and Docker image build. It skips changes that touch only `homey-app/**`.
- `homey-app-validate.yml`: lint and `homey app validate --level verified` for `homey-app/**` changes.
- `homey-app-publish.yml` (manual, needs the repository secret `HOMEY_PAT`), `homey-app-version.yml` (manual version bump and release tag), and `pages.yml`.

A passing CI run does not replace a live check on Homey or the server.

## 14. Current status

Terms: **implemented** (in the code), **approved** (agreed, not built), **open** (not verified or not started).

**Implemented:** the dashboard (clock and date, weather card with nine sources and four icon packs, measurement tiles, eight Quick Actions, notifications panel, error bar, camera and image popups, SSE updates); the settings with PIN (General, Quick actions, Notifications with the Blockly editor, Measurement tiles, Weather, integration tokens); the Notifications API v1 with managed tokens and expiry; the Homey Pro connection with realtime updates; Dutch and English localization; the Homey app's popup, notification and weather Flow cards and its dashboard device; camera snapshots and H.265 WebRTC through Homey, verified on a Homey Pro 2023.


## 15. Open items and known gaps

- **Visibility timeout:** end-to-end checks are open (refresh at the exact expiry, behaviour after disable, delete or reconfigure). The timer is implemented.
- **Error area:** the red bar shows only Quick Action errors. The central area for all dashboard errors is approved but not implemented. Open decisions: deduplication, expiry, maximum visible errors, technical detail, and persistence across reloads.
- **Camera:** H.265 playback in the tablet browser (Fully Kiosk on the Samsung Galaxy Tab A SM-T515) is not confirmed. Network access from the tablet to Homey on port 8555 is not confirmed. Camera tiles on the dashboard are not built.
- **Doorbell:** no doorbell event trigger. Door opening is not built. It is approved only as a separate, explicit user action with confirmation, authorization and audit.
- **Homey app:** installed and tested on a Homey Pro 2023. Not yet published; publishing needs the repository secret `HOMEY_PAT`.
- **Acceptance test:** a fresh container start with no persistent data has not been run yet.
- **Events:** only the Notifications API v1 is implemented. Sound and presentation events from external systems are not.
- **Themes:** no theme switcher, stored preference or second theme.
- **Homey reconnect:** the watchdog is implemented; its behaviour after a real Homey outage is not recorded as tested.
- **mDNS:** on the Ubuntu host, confirm that UDP 5353 coexists with the host's mDNS service and that a Homey app discovers the dashboard. Not recorded as done.
- **Settings PIN:** no rate limiting (section 11).
- **`settings-updated` sections:** notification and measurement-tile saves send `quick-actions`. Clients refresh on any value, so there is no functional impact, but the values should be made exact.
- **Server messages:** the external `/api/v1` messages and startup or developer messages stay English by design. Add every new dashboard message to both languages in `messages.ts`; the tests fail if a language is missing.
- **Weather:** the Weather settings page is implemented. The dashboard calls no external weather provider; the condition comes only from the API.
- **Swagger UI:** `docker/public/api-docs/index.html` loads swagger-ui from unpkg.com. The rest of the dashboard runs fully locally. The same Swagger UI is published on GitHub Pages at `https://roadxy.github.io/simple-dashboard/`, which is the fallback when the container cannot reach the internet. Vendoring `swagger-ui-dist` is not planned.

## 16. Documentation rules

- Keep this guide and the [User Guide](user-guide.md) accurate when behaviour changes.
- Separate implemented, approved and open. Never describe an approved design as built.
- No dated changelog sections. Put the history in commit messages.
- Keep `docs/api/openapi.yaml`, `docker/public/api-docs/openapi.yaml` and `homey-app/api/openapi.yaml` identical, apart from line endings.
