# CLAUDE.md

Instructions for AI coding assistants working in this repository.

## Project

Simple Dashboard shows Homey Pro 2023 data (weather, measurements, quick actions, notifications, camera and image popups) on a wall tablet. A Docker container on a home Ubuntu server runs the dashboard; a companion Homey Pro app sends it commands.
The repository is public. The dashboard is the only runtime that serves the website; the Homey app is an API client.

Read first: [docs/developer-guide.md](docs/developer-guide.md) (architecture, API, design system) and [docs/user-guide.md](docs/user-guide.md) (what users see).

## Repository layout

- `docker/`: dashboard. `src/server` (Fastify, all routes in `index.ts`), `src/client` (React, `main.tsx`, `style.css`, `locales/`), `src/shared`, `config/notifications` (default notifications), `public/` (troubleshooting pages, sounds, Swagger UI). Compose files and Dockerfile live here too.
- `homey-app/`: Homey Pro app. `app.ts`, `api.ts`, `drivers/`, `lib/dashboard-api/` (client and generated `schema.ts`), `.homeycompose/` (source of `app.json`, which is generated).
- `docs/`: documentation, `docs/api/openapi.yaml` (API contract), `docs/04-configuratie/schemas/` (notification JSON Schema).
- `.github/workflows/`: CI for dashboard, Homey app and API docs.
- Root `.env.example` is the template for the private `.env`. Never commit `.env`.

## Conventions

- Code comments, identifiers, API fields and documentation are in English.
- User-facing dashboard text goes through the localization files: add each key to both `docker/src/client/locales/en.json` and `nl.json`, with the same placeholders, and use the `t()` function. Do not hard-code text in components, validation, Blockly blocks or tooltips.
- Colours come only from tokens in `docker/src/client/style.css` (`--color-*` status families, `--settings-*`). Components never contain colour values. Themes change tokens only.
- Buttons use `--shape-radius-button`. Status labels use the pill standard at the end of `style.css`; add new labels to its selector list.
- Dropdowns use the `useDropdown` hook in `main.tsx`. Do not add a separate document listener or scroll logic.
- Interactive elements get the `settings-interactive` class.
- Documentation: no dated changelog sections. Keep the two guides accurate, and separate implemented, approved and open items.
- Do not invent features. If something cannot be verified in code, leave it out or mark it as open.

## Required checks before committing

Dashboard (run from `docker/`):

- `npx tsc -b`
- `npx vitest run`
- `npm run build`

Homey app (run from `homey-app/`):

- `npx tsc --noEmit`
- `npm run lint`
- After changing `homey-app/api/openapi.yaml`: `npm run generate:api`.

OpenAPI spec: after any change, copy the spec to `docs/api/openapi.yaml` and `docker/public/api-docs/openapi.yaml`. The three copies (including `homey-app/api/openapi.yaml`) must stay identical except for line endings. Lint it from the repository root with `npx --yes @redocly/cli lint docs/api/openapi.yaml`.

Run the checks that match what you changed. A green build does not replace a live check on Homey or the server.

## Deployment and server

- Production is updated with `~/bin/simple-dashboard-update.sh <branch>` on the owner's Ubuntu server. The script takes the branch as its argument.
- The production Compose file is `docker/compose.prod.yaml`. Do not combine it with `docker/compose.prod.bridge.yaml`.
- SSH access is configured on the owner's workstation. Ask the owner before any change on the server.
- Never write real IP addresses, host names, user names, key names or file paths from the server into the repository. Use placeholders such as `<server-ip>`, `<server-user>` and `<server-alias>`.

## Git

- Branches: `main` is the only long-lived branch. Feature work uses `feature/<topic>`. Feature branches may be deployed to the server for testing; afterwards the server returns to `main`.
- Commit messages use Conventional Commits: `feat`, `fix`, `refactor`, `docs`, `chore`, with a short imperative subject and a body that explains the why.
- End each commit message with the trailer `Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>`.
- Never force-push. Never skip hooks.
- Do not commit `docker/data/` or anything under `data/`. It holds runtime state.
- Commit only when asked.

## Security

- Never commit `.env`, Homey API tokens, Bearer tokens, the settings PIN, the settings session key (`settings-session.key`), or camera or image data.
- Tokens are shown once and stored only as hashes. Do not log secrets, `Authorization` headers or PINs.
- The settings PIN and camera routes are protected by the settings session. Keep that protection when you change those routes.
- The repository is public. Assume every file you add will be read by strangers.
