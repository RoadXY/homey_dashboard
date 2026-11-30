<img width="800" height="639" alt="simple_dashboard" src="https://github.com/user-attachments/assets/9f9269ea-159d-4afc-9f5f-e2b2378c3ead" />


# Simple Dashboard

A wall dashboard for Homey Pro. It shows the time, weather, measurements and Quick Actions, and it shows notifications and camera or image popups. It runs on a tablet or screen in the house.

It has two parts:

- **Dashboard container** (`docker/`): a Docker service that serves the web dashboard and its API.
- **Homey app** (`homey-app/`): adds Flow cards to Homey. It sends commands and notifications to the container.

## Purpose

- Show the state of the home on a screen, without opening the Homey app.
- Run Quick Actions and show notifications and camera or image popups from Homey Flows.
- Let other systems send weather, notifications and popups through an API with Bearer tokens.

## Why a container next to Homey

- **Separate resources.** The dashboard runs on its own host, so Homey Pro keeps its resources for automation.
- **Full web app.** A React interface, a Fastify API, Server-Sent Events and WebRTC camera streams are not limited by the Homey app runtime.
- **Easy updates.** Rebuild the container with one script, and roll back by deploying a branch.
- **Kiosk friendly.** Any browser on the local network can show the dashboard, for example a tablet in kiosk mode.
- **Owned data.** Settings and notification state live in one Docker volume that you can back up.

## Everything runs locally

- Interface, API and client: React, Vite, Fastify, `homey-api`, Blockly (visual condition editor).
- Icons: Material Design Icons (`@mdi/font`, `@mdi/svg`) and the weather icon packs, bundled in the build.
- Sounds for popups: stored in `docker/public/sounds`.
- Fonts: the system font stack, with no web font download.
- Live video: WebRTC from Homey to the browser through the dashboard server.
- Exception: the Swagger UI at `/api-docs/` loads its CSS and JavaScript from unpkg.com.

## Documentation

- [User guide](docs/user-guide.md): using the dashboard, settings, popups and FAQ.
- [Developer guide](docs/developer-guide.md): architecture, development, deployment, API and design system.
- [API documentation](docs/api/): OpenAPI specification, Swagger UI and event reference.
- [Swagger UI on GitHub Pages](https://roadxy.github.io/simple-dashboard/): the same API reference, available when the dashboard container cannot reach the internet.
