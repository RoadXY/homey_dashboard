# Simple Dashboard

Monorepository for the Simple Dashboard product: the Docker-hosted dashboard for Homey Pro 2023 and its companion Homey app.

## Repository layout

- `docker/` — dashboard website, API, Dockerfile, Compose files and Node.js project.
- `homey-app/` — Homey Pro app (drivers, Flow cards and app assets).
- `docs/` — shared project, architecture, API, developer and user documentation.
- `.github/` — repository-wide CI and documentation workflows.

The Docker application is the only component that serves the dashboard website. The Homey app is a separate integration client for the container's public API; it does not contain a second dashboard.

## Development

Run dashboard commands from `docker/`:

```bash
cd docker
npm ci
npm run dev
```

Build and test with `npm run typecheck`, `npm test` and `npm run build`.

For local Compose development, run from the repository root:

```bash
docker compose -f docker/compose.yaml up --build
```

The root `.env.example` is the template for a private root-level `.env`. Never commit secrets.

## Production deployment

The production Compose file is `docker/compose.prod.yaml`. The production environment file remains at repository root and is referenced as `../.env`. The Compose project name is explicitly `simple_dashboard` to preserve the existing production named volume `simple_dashboard_dashboard_data`.

The Ubuntu update script takes the branch as an argument, for example `~/bin/simple-dashboard-update.sh main`. `main` is the only long-lived branch; feature branches are merged into it. See the [developer guide](docs/developer-guide.md) for the deployment steps.
