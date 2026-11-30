import Fastify, { type FastifyReply } from "fastify";
import fastifyStatic from "@fastify/static";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { connectHomey, reconnectHomey, getHomeyInventory, getHomeyStatus, getHomeyDeviceReadings, getHomeyLogicVariables, getHomeyLanguage, homeyRealtime } from "./homey.js";
import { getDashboardNotifications, getNotificationConfigsForSettings, saveNotificationConfigsForSettings } from "./notifications.js";
import { createApiNotification, deleteApiNotification, getPublicApiNotifications, initializeApiNotificationExpiryMonitor, patchApiNotification, ApiNotificationValidationError, type ApiNotificationInput } from "./notifications-api.js";
import { getDashboardWeather, setWeatherCondition, WEATHER_CONDITIONS } from "./weather.js";
import { readDashboardSettings, saveDashboardSettings } from "./settings.js";
import { discoverHomeys, readHomeyConnectionConfig, readHomeyConnectionPublic, saveHomeyConnectionConfig, testHomeyConnection } from "./homey-connection.js";
import { createBearerToken, isValidBearerToken, listBearerTokens, revokeBearerToken } from "./bearer-tokens.js";
import { readQuickActions, saveQuickActions } from "./quick-actions.js";
import { readMeasurementTiles, saveMeasurementTiles } from "./measurement-tiles.js";
import { readWeatherSettings, saveWeatherSettings } from "./weather-settings.js";
import { getMeasurementSourceCatalog, getNotificationSourceCatalog, getMeasurementTileValues, getWeatherSourceCatalog, getWeatherSourceValues } from "./homey.js";
import { executeQuickAction, getQuickActionCatalog, getQuickActionStatuses } from "./homey.js";
import { CameraRequestError, createCameraWebRtcSession, getCameraSnapshot, getHomeyCameraByDeviceId, getHomeyCameras, keepCameraWebRtcSessionAlive } from "./cameras.js";
import { cameraPopupRealtime, closeCameraPopup, getActiveCameraPopup, getActiveCameraPopupVideoId, showCameraPopup, validateCameraPopupInput, type CameraPopupInput } from "./camera-popup.js";
import { closeImagePopup, getActiveImagePopup, getActiveImagePopupImage, imagePopupRealtime, showImagePopup, validateImagePopupInput } from "./image-popup.js";
import os from "node:os";
import { EventEmitter } from "node:events";
import { statfs } from "node:fs/promises";
import { readFile, mkdir, readdir } from "node:fs/promises";
import { randomBytes, createHmac, timingSafeEqual } from "node:crypto";
import { startMdnsDiscovery } from "./mdns.js";
import { localizedErrorMessage, translate, type MessageKey, type ServerLanguage } from "./messages.js";
import { writeFileAtomic } from "./atomic-file.js";

const app = Fastify({ logger: true });
const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? "0.0.0.0";

const startedAt = Date.now();
const dataDirectory = process.env.DATA_DIR ?? join(process.cwd(), "data");
const SETTINGS_SESSION_COOKIE = "homey_settings";
const SETTINGS_SESSION_IDLE_MS = 30 * 60 * 1000;
let settingsSessionSecret: Buffer;
const settingsRealtime = new EventEmitter();
const notificationsRealtime = new EventEmitter();
let mdnsDiscovery: Awaited<ReturnType<typeof startMdnsDiscovery>> | null = null;
const mdnsLogger = {
  info: (data: unknown, message?: string) => app.log.info(data, message),
  warn: (data: unknown, message?: string) => app.log.warn(data, message),
};
async function applyMdnsInstallationName(name: string): Promise<void> {
  await mdnsDiscovery?.close();
  mdnsDiscovery = await startMdnsDiscovery({
    dataDirectory,
    port,
    configuredName: name,
    enabled: process.env.MDNS_ENABLED !== "false",
    logger: mdnsLogger,
  });
}
function broadcastSettingsUpdated(section: "general" | "quick-actions" | "notifications" | "weather"): void {
  settingsRealtime.emit("updated", { section, updatedAt: new Date().toISOString() });
}
function settingsCookieValue(expiresAt: number): string {
  const payload = Buffer.from(String(expiresAt)).toString("base64url");
  const signature = createHmac("sha256", settingsSessionSecret).update(payload).digest("base64url");
  return payload + "." + signature;
}
function setSettingsCookie(reply: { header(name: string, value: string): unknown }, expiresAt: number): void {
  const maxAge = Math.max(0, Math.floor((expiresAt - Date.now()) / 1000));
  reply.header("Set-Cookie", `${SETTINGS_SESSION_COOKIE}=${settingsCookieValue(expiresAt)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}`);
}
function clearSettingsCookie(reply: { header(name: string, value: string): unknown }): void {
  reply.header("Set-Cookie", `${SETTINGS_SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0`);
}
function hasSettingsSession(request: { headers: Record<string, string | string[] | undefined> }, reply: { header(name: string, value: string): unknown }): boolean {
  const cookieHeader = request.headers.cookie;
  if (typeof cookieHeader !== "string") return false;
  const cookie = cookieHeader.split(";").map(part => part.trim()).find(part => part.startsWith(SETTINGS_SESSION_COOKIE + "="));
  const value = cookie?.slice(SETTINGS_SESSION_COOKIE.length + 1);
  if (!value) return false;
  const [payload, suppliedSignature] = value.split(".");
  if (!payload || !suppliedSignature) return false;
  const expectedSignature = createHmac("sha256", settingsSessionSecret).update(payload).digest();
  let actualSignature: Buffer;
  try { actualSignature = Buffer.from(suppliedSignature, "base64url"); } catch { return false; }
  if (actualSignature.length !== expectedSignature.length || !timingSafeEqual(actualSignature, expectedSignature)) return false;
  const expiresAt = Number(Buffer.from(payload, "base64url").toString("utf8"));
  if (!Number.isSafeInteger(expiresAt) || expiresAt <= Date.now()) return false;
  setSettingsCookie(reply, Date.now() + SETTINGS_SESSION_IDLE_MS);
  return true;
}
async function initializeSettingsSessionSecret(): Promise<void> {
  await mkdir(dataDirectory, { recursive: true });
  const secretPath = join(dataDirectory, "settings-session.key");
  if (existsSync(secretPath)) {
    settingsSessionSecret = await readFile(secretPath);
    if (settingsSessionSecret.length < 32) throw new Error("Settings session key is invalid; inspect the persistent data volume.");
    return;
  }
  const generated = randomBytes(48);
  await writeFileAtomic(secretPath, generated);
  settingsSessionSecret = generated;
}

app.get("/api/health/live", async () => ({
  status: "ok",
  application: "simple-dashboard",
  uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
}));

app.get("/api/health/ready", async () => ({
  status: "ready",
  application: "simple-dashboard",
  uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
}));

// Backwards-compatible aggregate endpoint; Homey availability is informational,
// not a prerequisite for the dashboard container to be healthy.
app.get("/api/health", async () => ({
  status: "ok",
  readiness: "ready",
  application: "simple-dashboard",
  uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
  homey: getHomeyStatus().state,
}));

app.get("/api/homey/status", async () => getHomeyStatus());

/** Used when SETTINGS_PIN is not set. Change it by setting SETTINGS_PIN. */
const DEFAULT_SETTINGS_PIN = "12345";

function effectiveSettingsPin(): string {
  return process.env.SETTINGS_PIN?.trim() || DEFAULT_SETTINGS_PIN;
}

// Tells the PIN screen whether to show the default-code hint. Only the boolean is returned.
app.get("/api/settings/pin-status", async () => ({ showDefaultHint: effectiveSettingsPin() === DEFAULT_SETTINGS_PIN }));

app.post("/api/settings/unlock", async (request, reply) => {
  const configuredPin = effectiveSettingsPin();
  const body = request.body as { pin?: unknown } | undefined;
  if (typeof body?.pin !== "string" || body.pin !== configuredPin) {
    return reply.code(401).send({ error: translate("settings.pinIncorrect") });
  }
  setSettingsCookie(reply, Date.now() + SETTINGS_SESSION_IDLE_MS);
  return { unlocked: true };
});

app.get("/api/settings/session", async (request, reply) => {
  if (!hasSettingsSession(request, reply)) return reply.code(401).send({ authenticated: false });
  return { authenticated: true, idleTimeoutSeconds: SETTINGS_SESSION_IDLE_MS / 1000 };
});
app.post("/api/settings/session/refresh", async (request, reply) => {
  if (request.headers["x-settings-activity"] !== "1" || !hasSettingsSession(request, reply)) {
    return reply.code(401).send({ authenticated: false });
  }
  return { authenticated: true };
});
app.post("/api/settings/logout", async (_request, reply) => {
  clearSettingsCookie(reply);
  return { loggedOut: true };
});


const localeDirectory = join(dataDirectory, "locales");
const defaultLocaleDirectory = existsSync(join(process.cwd(), "default-locales"))
  ? join(process.cwd(), "default-locales")
  : join(process.cwd(), "src", "client", "locales");

async function initializeLocaleFiles(): Promise<void> {
  await mkdir(localeDirectory, { recursive: true });
  const defaults = await readdir(defaultLocaleDirectory);
  for (const file of defaults) {
    if (!/^(languages|[a-z]{2}(-[A-Z]{2})?)\.json$/.test(file) && file !== "README.txt") continue;
    const source = join(defaultLocaleDirectory, file);
    const target = join(localeDirectory, file);
    if (!existsSync(target)) {
      await writeFileAtomic(target, await readFile(source, "utf8"));
      continue;
    }
    if (!file.endsWith(".json")) continue;
    try {
      const defaults = JSON.parse(await readFile(source, "utf8")) as Record<string, unknown>;
      const current = JSON.parse(await readFile(target, "utf8")) as Record<string, unknown>;
      let merged: Record<string, unknown>;
      if (file === "languages.json") {
        const defaultLanguages = Array.isArray(defaults.languages) ? defaults.languages as Array<{ id?: string }> : [];
        const currentLanguages = Array.isArray(current.languages) ? current.languages as Array<{ id?: string }> : [];
        const knownIds = new Set(currentLanguages.map((language) => language.id));
        merged = {
          ...defaults,
          ...current,
          languages: [...currentLanguages, ...defaultLanguages.filter((language) => !knownIds.has(language.id))],
        };
      } else {
        merged = { ...defaults, ...current };
        // These legacy Homey-only labels are no longer canonical API conditions.
        delete merged["weather.condition.clear"];
        delete merged["weather.condition.wind"];
      }
      const serialized = JSON.stringify(merged, null, 2) + "\n";
      if (serialized !== JSON.stringify(current, null, 2) + "\n") {
        await writeFileAtomic(target, serialized);
      }
    } catch (error) {
      app.log.warn({ file, error }, "Could not merge default locale file; preserving existing file.");
    }
  }
}

app.get("/api/locales/registry", async (_request, reply) => {
  try {
    const registry = await readFile(join(localeDirectory, "languages.json"), "utf8");
    return reply.type("application/json; charset=utf-8").header("Cache-Control", "no-store").send(registry);
  } catch {
    return reply.code(503).send({ error: translate("locales.registryUnavailable") });
  }
});
app.get<{ Params: { file: string } }>("/api/locales/:file", async (request, reply) => {
  const file = request.params.file;
  if (!/^[a-z]{2}(-[A-Z]{2})?\.json$/.test(file)) {
    return reply.code(400).send({ error: translate("locales.invalidFilename") });
  }
  try {
    const dictionary = await readFile(join(localeDirectory, file), "utf8");
    return reply.type("application/json; charset=utf-8").header("Cache-Control", "no-store").send(dictionary);
  } catch {
    return reply.code(404).send({ error: translate("locales.notFound") });
  }
});

app.get("/api/settings/language", async () => {
  const settings = await readDashboardSettings();
  return { language: settings.language, notificationTimeout: settings.notificationTimeout };
});

app.get("/api/settings/general", async (request, reply) => {
  if (!hasSettingsSession(request, reply)) return reply.code(401).send({ error: translate("settings.sessionExpired") });
  return readDashboardSettings();
});

app.post("/api/settings/general", async (request, reply) => {
  if (!hasSettingsSession(request, reply)) return reply.code(401).send({ error: translate("settings.sessionExpired") });
  try {
    const previousSettings = await readDashboardSettings();
    const settings = await saveDashboardSettings(request.body);
    if (settings.installationName !== previousSettings.installationName) {
      await applyMdnsInstallationName(settings.installationName);
    }
    broadcastSettingsUpdated("general");
    return settings;
  } catch (error) {
    return reply.code(400).send({ error: localizedErrorMessage(error, "settings.saveGeneralFailed") });
  }
});

app.get("/api/settings/homey-connection", async (request, reply) => {
  if (!hasSettingsSession(request, reply)) return reply.code(401).send({ error: translate("settings.sessionExpired") });
  return readHomeyConnectionPublic();
});

app.post("/api/settings/homey-connection", async (request, reply) => {
  if (!hasSettingsSession(request, reply)) return reply.code(401).send({ error: translate("settings.sessionExpired") });
  try {
    const saved = await saveHomeyConnectionConfig(request.body);
    broadcastSettingsUpdated("general");
    const connection = await reconnectHomey();
    return { ...saved, connection };
  } catch (error) {
    return reply.code(400).send({ error: localizedErrorMessage(error, "settings.saveHomeyConnectionFailed") });
  }
});

app.post("/api/settings/homey-connection/test", async (request, reply) => {
  if (!hasSettingsSession(request, reply)) return reply.code(401).send({ error: translate("settings.sessionExpired") });
  const body = request.body as { address?: unknown; token?: unknown } | undefined;
  const stored = await readHomeyConnectionConfig();
  return testHomeyConnection({ address: body?.address, token: typeof body?.token === "string" && body.token.trim() ? body.token : stored.token });
});

app.post("/api/settings/homey-connection/discover", async (request, reply) => {
  if (!hasSettingsSession(request, reply)) return reply.code(401).send({ error: translate("settings.sessionExpired") });
  return { devices: await discoverHomeys() };
});

app.get("/api/dashboard/quick-actions", async () => ({ actions: await readQuickActions() }));

app.get("/api/settings/dashboard-actions", async (request, reply) => {
  if (!hasSettingsSession(request, reply)) return reply.code(401).send({ error: translate("settings.sessionExpired") });
  return { actions: await readQuickActions() };
});

app.post("/api/settings/dashboard-actions", async (request, reply) => {
  if (!hasSettingsSession(request, reply)) return reply.code(401).send({ error: translate("settings.sessionExpired") });
  try {
    const body = request.body as { actions?: unknown } | undefined;
    const actions = await saveQuickActions(body?.actions);
    broadcastSettingsUpdated("quick-actions");
    return { actions };
  } catch (error) {
    return reply.code(400).send({ error: localizedErrorMessage(error, "settings.saveQuickActionsFailed") });
  }
});

app.get("/api/settings/quick-action-catalog", async (request, reply) => {
  if (!hasSettingsSession(request, reply)) return reply.code(401).send({ error: translate("settings.sessionExpired") });
  try { return await getQuickActionCatalog(); }
  catch (error) { return reply.code(503).send({ error: localizedErrorMessage(error, "quickAction.overviewFailed") }); }
});

app.get("/api/dashboard/quick-action-status", async (_request, reply) => {
  try {
    const actions = await readQuickActions();
    return { statuses: await getQuickActionStatuses(actions) };
  } catch (error) {
    return reply.code(503).send({ error: localizedErrorMessage(error, "quickAction.statusFailed") });
  }
});

app.post<{ Params: { id: string } }>("/api/homey/quick-actions/:id/execute", async (request, reply) => {
  const actions = await readQuickActions();
  const action = actions.find((item) => item.id === request.params.id);
  if (!action) return reply.code(404).send({ error: translate("quickAction.notFound") });
  if (action.type === "flow" && !action.flowId) return reply.code(409).send({ error: translate("quickAction.notConfigured") });
  if (action.type === "device" && (!action.deviceId || !action.capabilityId || (action.value === null && action.booleanMode !== "toggle"))) return reply.code(409).send({ error: translate("quickAction.notConfigured") });
  try {
    const result = await executeQuickAction(action);
    return { ...result, actionId: action.id };
  } catch (error) {
    return reply.code(502).send({ error: localizedErrorMessage(error, "quickAction.executeFailed") });
  }
});

app.get("/api/settings/notifications", async (request, reply) => {
  if (!hasSettingsSession(request, reply)) return reply.code(401).send({ error: translate("settings.sessionExpired") });
  try { return { notifications: await getNotificationConfigsForSettings() }; }
  catch (error) { return reply.code(500).send({ error: localizedErrorMessage(error, "settings.loadNotificationsFailed") }); }
});
app.post("/api/settings/notifications", async (request, reply) => {
  if (!hasSettingsSession(request, reply)) return reply.code(401).send({ error: translate("settings.sessionExpired") });
  try {
    const body = request.body as { notifications?: unknown } | undefined;
    const notifications = await saveNotificationConfigsForSettings(body?.notifications);
    broadcastSettingsUpdated("quick-actions");
    return { notifications };
  } catch (error) {
    return reply.code(400).send({ error: localizedErrorMessage(error, "settings.saveNotificationsFailed") });
  }
});

app.get("/api/settings/measurement-tiles", async (request, reply) => {
  if (!hasSettingsSession(request, reply)) return reply.code(401).send({ error: translate("settings.sessionExpired") });
  return await readMeasurementTiles();
});
app.post("/api/settings/measurement-tiles", async (request, reply) => {
  if (!hasSettingsSession(request, reply)) return reply.code(401).send({ error: translate("settings.sessionExpired") });
  try {
    const body = request.body as { count?: unknown; tiles?: unknown } | undefined;
    const settings = await saveMeasurementTiles(body);
    broadcastSettingsUpdated("quick-actions");
    return settings;
  } catch (error) {
    return reply.code(400).send({ error: localizedErrorMessage(error, "settings.saveMeasurementTilesFailed") });
  }
});
app.get("/api/settings/notification-sources", async (request, reply) => {
  if (!hasSettingsSession(request, reply)) return reply.code(401).send({ error: translate("settings.sessionExpired") });
  try { return await getNotificationSourceCatalog(); }
  catch (error) { return reply.code(503).send({ error: localizedErrorMessage(error, "settings.loadNotificationSourcesFailed") }); }
});
app.get("/api/settings/measurement-sources", async (request, reply) => {
  if (!hasSettingsSession(request, reply)) return reply.code(401).send({ error: translate("settings.sessionExpired") });
  try { return await getMeasurementSourceCatalog(); }
  catch (error) { return reply.code(503).send({ error: localizedErrorMessage(error, "settings.loadMeasurementSourcesFailed") }); }
});
app.get("/api/dashboard/measurement-tiles", async (_request, reply) => {
  try {
    const settings = await readMeasurementTiles();
    const tiles = settings.tiles.slice(0, settings.count);
    return { count: settings.count, tiles, ...(await getMeasurementTileValues(tiles)) };
  } catch (error) {
    return reply.code(503).send({ error: localizedErrorMessage(error, "measurementTiles.valuesFailed") });
  }
});

app.get("/api/settings/weather", async (request, reply) => {
  if (!hasSettingsSession(request, reply)) return reply.code(401).send({ error: translate("settings.sessionExpired") });
  return await readWeatherSettings();
});
app.post("/api/settings/weather", async (request, reply) => {
  if (!hasSettingsSession(request, reply)) return reply.code(401).send({ error: translate("settings.sessionExpired") });
  try {
    const body = request.body as { sources?: unknown; iconPack?: unknown } | undefined;
    const settings = await saveWeatherSettings(body);
    broadcastSettingsUpdated("weather");
    return settings;
  } catch (error) {
    return reply.code(400).send({ error: localizedErrorMessage(error, "settings.saveWeatherFailed") });
  }
});
app.get("/api/settings/weather-sources", async (request, reply) => {
  if (!hasSettingsSession(request, reply)) return reply.code(401).send({ error: translate("settings.sessionExpired") });
  try { return await getWeatherSourceCatalog(); }
  catch (error) { return reply.code(503).send({ error: localizedErrorMessage(error, "settings.loadWeatherSourcesFailed") }); }
});
app.get("/api/dashboard/weather-values", async (_request, reply) => {
  try {
    const settings = await readWeatherSettings();
    return { settings, ...(await getWeatherSourceValues(settings)) };
  } catch (error) {
    return reply.code(503).send({ error: localizedErrorMessage(error, "weather.valuesFailed") });
  }
});

app.get("/api/settings/bearer-tokens", async (request, reply) => {
  if (!hasSettingsSession(request, reply)) return reply.code(401).send({ error: translate("settings.sessionExpired") });
  return { tokens: await listBearerTokens() };
});

app.post<{ Body: { name?: unknown } }>("/api/settings/bearer-tokens", async (request, reply) => {
  if (!hasSettingsSession(request, reply)) return reply.code(401).send({ error: translate("settings.sessionExpired") });
  if (typeof request.body?.name !== "string") return reply.code(400).send({ error: translate("bearerToken.nameRequired") });
  try {
    const created = await createBearerToken(request.body.name);
    return reply.code(201).send(created);
  } catch (error) {
    return reply.code(400).send({ error: localizedErrorMessage(error, "bearerToken.createFailed") });
  }
});

app.delete<{ Params: { id: string } }>("/api/settings/bearer-tokens/:id", async (request, reply) => {
  if (!hasSettingsSession(request, reply)) return reply.code(401).send({ error: translate("settings.sessionExpired") });
  const revoked = await revokeBearerToken(request.params.id);
  return revoked ? reply.code(204).send() : reply.code(404).send({ error: translate("bearerToken.notFound") });
});

app.get("/api/system/status", async () => {
  let version = translate("system.versionUnknown");
  try {
    const packageInfo = JSON.parse(await readFile(join(process.cwd(), "package.json"), "utf8")) as { version?: string };
    version = packageInfo.version ?? version;
  } catch { /* package metadata is optional in the runtime image */ }
  let storage: { totalBytes: number; freeBytes: number } | null = null;
  try {
    const fs = await statfs(process.env.DATA_DIR ?? join(process.cwd(), "data"));
    storage = { totalBytes: Number(fs.blocks * fs.bsize), freeBytes: Number(fs.bavail * fs.bsize) };
  } catch { /* data volume may not exist until first save */ }
  const homeyLanguage = await getHomeyLanguage();
  return {
    homey: getHomeyStatus(),
    homeyLanguage,
    service: "running",
    version,
    updatedAt: new Date().toISOString(),
    uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
    memory: { totalBytes: os.totalmem(), freeBytes: os.freemem(), usedBytes: os.totalmem() - os.freemem() },
    storage,
    platform: "Homey Pro 2023",
  };
});

app.get("/api/events", async (_request, reply) => {
  reply.hijack();
  reply.raw.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  reply.raw.write(`event: ready\ndata: ${JSON.stringify({ homey: getHomeyStatus(), connectedAt: new Date().toISOString() })}\n\n`);
  // A client that connects or reloads while a popup is active receives it immediately.
  const activeCameraPopup = getActiveCameraPopup();
  if (activeCameraPopup) reply.raw.write(`event: camera-popup\ndata: ${JSON.stringify(activeCameraPopup)}\n\n`);
  const activeImagePopup = getActiveImagePopup();
  if (activeImagePopup) reply.raw.write(`event: image-popup\ndata: ${JSON.stringify(activeImagePopup)}\n\n`);

  const onCameraPopup = (payload: unknown) => {
    if (!reply.raw.destroyed) reply.raw.write(`event: camera-popup\ndata: ${JSON.stringify(payload)}\n\n`);
  };
  const onCameraPopupClosed = (payload: unknown) => {
    if (!reply.raw.destroyed) reply.raw.write(`event: camera-popup-closed\ndata: ${JSON.stringify(payload)}\n\n`);
  };
  const onImagePopup = (payload: unknown) => {
    if (!reply.raw.destroyed) reply.raw.write(`event: image-popup\ndata: ${JSON.stringify(payload)}\n\n`);
  };
  const onImagePopupClosed = (payload: unknown) => {
    if (!reply.raw.destroyed) reply.raw.write(`event: image-popup-closed\ndata: ${JSON.stringify(payload)}\n\n`);
  };
  const onUpdate = (payload: unknown) => {
    if (!reply.raw.destroyed) reply.raw.write(`event: homey-update\ndata: ${JSON.stringify(payload)}\n\n`);
  };
  const onConnected = (payload: unknown) => {
    if (!reply.raw.destroyed) reply.raw.write(`event: homey-connected\ndata: ${JSON.stringify(payload)}\n\n`);
  };
  const onDisconnected = (payload: unknown) => {
    if (!reply.raw.destroyed) reply.raw.write(`event: homey-disconnected\ndata: ${JSON.stringify(payload)}\n\n`);
  };
  const onSettingsUpdated = (payload: unknown) => {
    if (!reply.raw.destroyed) reply.raw.write(`event: settings-updated\ndata: ${JSON.stringify(payload)}\n\n`);
  };
  const onNotificationsUpdated = (payload: unknown) => {
    if (!reply.raw.destroyed) reply.raw.write(`event: notifications-updated\ndata: ${JSON.stringify(payload)}\n\n`);
  };
  const heartbeat = setInterval(() => {
    if (!reply.raw.destroyed) reply.raw.write(`: keepalive ${Date.now()}\n\n`);
  }, 20_000);

  homeyRealtime.on("update", onUpdate);
  homeyRealtime.on("connected", onConnected);
  homeyRealtime.on("disconnected", onDisconnected);
  settingsRealtime.on("updated", onSettingsUpdated);
  notificationsRealtime.on("updated", onNotificationsUpdated);
  cameraPopupRealtime.on("show", onCameraPopup);
  cameraPopupRealtime.on("closed", onCameraPopupClosed);
  imagePopupRealtime.on("show", onImagePopup);
  imagePopupRealtime.on("closed", onImagePopupClosed);
  reply.raw.on("close", () => {
    clearInterval(heartbeat);
    homeyRealtime.off("update", onUpdate);
    homeyRealtime.off("connected", onConnected);
    homeyRealtime.off("disconnected", onDisconnected);
    settingsRealtime.off("updated", onSettingsUpdated);
    notificationsRealtime.off("updated", onNotificationsUpdated);
    cameraPopupRealtime.off("show", onCameraPopup);
    cameraPopupRealtime.off("closed", onCameraPopupClosed);
    imagePopupRealtime.off("show", onImagePopup);
    imagePopupRealtime.off("closed", onImagePopupClosed);
  });
});


async function hasBearerToken(request: { headers: Record<string, string | string[] | undefined> }): Promise<boolean> {
  const authorization = request.headers.authorization;
  if (typeof authorization !== "string" || !authorization.startsWith("Bearer ")) return false;
  const supplied = authorization.slice(7);
  return isValidBearerToken(supplied);
}

app.get("/api/v1/weather/conditions", async () => ({
  conditions: WEATHER_CONDITIONS,
}));

app.post<{ Body: { condition?: unknown } }>("/api/v1/weather/conditions", async (request, reply) => {
  if (!(await hasBearerToken(request))) return reply.code(401).send({ error: "A valid Bearer token is required." });
  const condition = request.body?.condition;
  if (typeof condition !== "string" || !(WEATHER_CONDITIONS as readonly string[]).includes(condition)) {
    return reply.code(400).send({
      error: "Invalid weather condition.",
      allowedValues: WEATHER_CONDITIONS,
    });
  }
  try {
    const stored = await setWeatherCondition(condition as typeof WEATHER_CONDITIONS[number]);
    return reply.code(200).send({ condition: stored.condition, receivedAt: stored.receivedAt, source: "api" });
  } catch (error) {
    app.log.error(error);
    return reply.code(500).send({ error: "Weather condition could not be saved." });
  }
});

app.get("/api/weather", async (_request, reply) => {
  try {
    return await getDashboardWeather();
  } catch (error) {
    app.log.error(error);
    return reply.code(500).send({ error: translate("weather.loadFailed") });
  }
});


// External notification API. Ownership is enforced by the API's dedicated store;
// the existing Blockly notification configuration is never mutated here.
function broadcastNotificationsUpdated(): void {
  notificationsRealtime.emit("updated", { updatedAt: new Date().toISOString() });
}

function validateApiNotificationBody(body: unknown, allowed: readonly string[]): Record<string, unknown> | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const value = body as Record<string, unknown>;
  if (Object.keys(value).some((key) => !allowed.includes(key))) return null;
  return value;
}

app.get("/api/v1/notifications", async (request, reply) => {
  if (!(await hasBearerToken(request))) return reply.code(401).send({ error: "A valid Bearer token is required." });
  try {
    return { notifications: await getPublicApiNotifications() };
  } catch (error) {
    app.log.error(error);
    return reply.code(500).send({ error: "Notifications could not be loaded." });
  }
});

app.post("/api/v1/notifications", async (request, reply) => {
  if (!(await hasBearerToken(request))) return reply.code(401).send({ error: "A valid Bearer token is required." });
  const body = validateApiNotificationBody(request.body, ["title", "message", "severity", "expiresAt"]);
  if (!body || !("title" in body) || !("message" in body) || !("severity" in body)) {
    return reply.code(400).send({ error: "title, message and severity are required; unknown fields are not allowed." });
  }
  try {
    const created = await createApiNotification(body as unknown as ApiNotificationInput);
    broadcastNotificationsUpdated();
    return reply.code(201).send(created);
  } catch (error) {
    if (error instanceof ApiNotificationValidationError) return reply.code(400).send({ error: error.message });
    app.log.error(error);
    return reply.code(500).send({ error: "Notification could not be saved." });
  }
});

app.patch<{ Params: { id: string } }>("/api/v1/notifications/:id", async (request, reply) => {
  if (!(await hasBearerToken(request))) return reply.code(401).send({ error: "A valid Bearer token is required." });
  const body = validateApiNotificationBody(request.body, ["title", "message", "severity", "expiresAt"]);
  if (!body || Object.keys(body).length === 0) return reply.code(400).send({ error: "A non-empty valid patch body is required." });
  try {
    const updated = await patchApiNotification(request.params.id, body);
    if (updated) {
      broadcastNotificationsUpdated();
      return updated;
    }
    const configs = await getNotificationConfigsForSettings();
    if (configs.some((config) => config.id === request.params.id)) return reply.code(403).send({ error: "This notification is not managed by the Notifications API." });
    return reply.code(404).send({ error: "Notification not found." });
  } catch (error) {
    if (error instanceof ApiNotificationValidationError) return reply.code(400).send({ error: error.message });
    app.log.error(error);
    return reply.code(500).send({ error: "Notification could not be saved." });
  }
});

app.delete<{ Params: { id: string } }>("/api/v1/notifications/:id", async (request, reply) => {
  if (!(await hasBearerToken(request))) return reply.code(401).send({ error: "A valid Bearer token is required." });
  try {
    const deleted = await deleteApiNotification(request.params.id);
    if (deleted) {
      broadcastNotificationsUpdated();
      return reply.code(204).send();
    }
    const configs = await getNotificationConfigsForSettings();
    if (configs.some((config) => config.id === request.params.id)) return reply.code(403).send({ error: "This notification is not managed by the Notifications API." });
    return reply.code(404).send({ error: "Notification not found." });
  } catch (error) {
    app.log.error(error);
    return reply.code(500).send({ error: "Notification could not be deleted." });
  }
});

app.get("/api/notifications", async (_request, reply) => {
  try {
    return await getDashboardNotifications();
  } catch (error) {
    app.log.error(error);
    return reply.code(500).send({ error: translate("notifications.loadFailed") });
  }
});

app.post("/api/homey/connect", async () => connectHomey());

app.get("/api/homey/readings", async (_request, reply) => {
  try {
    const ids = [
      "2c7a4148-1042-4dd5-80d4-81d07bcf66ed",
      "5f6616bc-e761-4462-a648-e3ed1f07e5c9",
      "2d5302a8-5be9-47ca-b858-59693523fd93",
      "42b24797-915e-4d2d-bbe9-c7ee7c6378b4",
      "a9cc989a-8672-4bb6-9da0-c0893a02d2f5",
      "ba9336e2-f4ed-417c-bba6-3fafb735e61a",
      "58f20a55-90b3-49cf-9af0-53a40f6e501c",
      "c7e68c38-1588-4c93-9db8-e854f4d251ab"
    ];
    return await getHomeyDeviceReadings(ids);
  } catch (error) {
    return reply.code(503).send({ error: localizedErrorMessage(error, "homey.readingsFailed") });
  }
});


app.get("/api/homey/logic", async (_request, reply) => {
  try {
    return await getHomeyLogicVariables([
      "temperatuur_gemiddeld_keuken",
      "temperatuur_gemiddeld_woonkamer",
    ]);
  } catch (error) {
    return reply.code(503).send({
      error: localizedErrorMessage(error, "homey.logicReadFailed"),
      hint: translate("homey.logicReadHint"),
    });
  }
});

app.get("/api/homey/inventory", async (_request, reply) => {
  try {
    return await getHomeyInventory();
  } catch (error) {
    return reply.code(503).send({
      error: localizedErrorMessage(error, "homey.inventoryFailed"),
    });
  }
});

// Troubleshooting tools. Camera data is privacy-sensitive, so every camera
// endpoint requires the PIN-protected settings session.
function sendCameraError(reply: FastifyReply, error: unknown, fallbackKey: MessageKey, language?: ServerLanguage) {
  const statusCode = error instanceof CameraRequestError ? error.statusCode : 503;
  return reply.code(statusCode).send({ error: localizedErrorMessage(error, fallbackKey, language) });
}

app.get("/api/troubleshooting/cameras", async (request, reply) => {
  if (!hasSettingsSession(request, reply)) return reply.code(401).send({ error: translate("settings.sessionExpired") });
  try {
    return await getHomeyCameras();
  } catch (error) {
    return sendCameraError(reply, error, "camera.listFailed");
  }
});

app.get<{ Params: { deviceId: string } }>("/api/troubleshooting/cameras/:deviceId/snapshot", async (request, reply) => {
  if (!hasSettingsSession(request, reply)) return reply.code(401).send({ error: translate("settings.sessionExpired") });
  try {
    const snapshot = await getCameraSnapshot(request.params.deviceId);
    return reply.type(snapshot.contentType).header("Cache-Control", "no-store").send(snapshot.body);
  } catch (error) {
    return sendCameraError(reply, error, "camera.snapshotFailed");
  }
});

app.post<{ Params: { videoId: string } }>("/api/troubleshooting/videos/:videoId/offer", async (request, reply) => {
  if (!hasSettingsSession(request, reply)) return reply.code(401).send({ error: translate("settings.sessionExpired") });
  try {
    return await createCameraWebRtcSession(request.params.videoId, (request.body as { offer?: unknown } | undefined)?.offer);
  } catch (error) {
    return sendCameraError(reply, error, "camera.webRtcFailed");
  }
});

app.post<{ Params: { videoId: string } }>("/api/troubleshooting/videos/:videoId/keep-alive", async (request, reply) => {
  if (!hasSettingsSession(request, reply)) return reply.code(401).send({ error: translate("settings.sessionExpired") });
  try {
    await keepCameraWebRtcSessionAlive(request.params.videoId, (request.body as { streamId?: unknown } | undefined)?.streamId);
    return { kept: true };
  } catch (error) {
    return sendCameraError(reply, error, "camera.keepAliveFailed");
  }
});

// Camera popup. The external trigger uses the same managed Bearer tokens as the
// Notifications API. The dashboard display endpoints do not need the PIN, but they
// only reach the camera of the currently active popup. See src/server/camera-popup.ts.
app.get("/api/v1/camera-popup", async (request, reply) => {
  if (!(await hasBearerToken(request))) return reply.code(401).send({ error: "A valid Bearer token is required." });
  return { active: getActiveCameraPopup() !== null };
});

app.post("/api/v1/camera-popup", async (request, reply) => {
  if (!(await hasBearerToken(request))) return reply.code(401).send({ error: "A valid Bearer token is required." });
  let input: CameraPopupInput;
  try {
    input = validateCameraPopupInput(request.body);
  } catch (error) {
    return reply.code(400).send({ error: error instanceof Error ? error.message : "Invalid camera popup." });
  }
  try {
    const camera = await getHomeyCameraByDeviceId(input.deviceId);
    if (!camera.available) return reply.code(409).send({ error: "The camera is currently unavailable in Homey." });
    const video = camera.videos[0];
    if (!video) return reply.code(400).send({ error: "This device has no live video; only cameras with live video can show a popup." });
    // Only one popup is shown at a time, so an open image popup is replaced.
    closeImagePopup("replaced");
    return reply.code(201).send(showCameraPopup(input, { cameraName: camera.name, videoId: video.id }));
  } catch (error) {
    return sendCameraError(reply, error, "camera.popupFailed", "en");
  }
});

app.delete("/api/v1/camera-popup", async (request, reply) => {
  if (!(await hasBearerToken(request))) return reply.code(401).send({ error: "A valid Bearer token is required." });
  return { closed: closeCameraPopup("api") };
});

app.post("/api/camera-popup/dismiss", async (request, reply) => {
  const id = (request.body as { id?: unknown } | undefined)?.id;
  if (typeof id !== "string" || !id) return reply.code(400).send({ error: translate("popup.idRequired") });
  return { closed: closeCameraPopup("dismissed", id) };
});

app.post("/api/camera-popup/offer", async (request, reply) => {
  const videoId = getActiveCameraPopupVideoId();
  if (!videoId) return reply.code(409).send({ error: translate("camera.noActivePopup") });
  try {
    return await createCameraWebRtcSession(videoId, (request.body as { offer?: unknown } | undefined)?.offer);
  } catch (error) {
    return sendCameraError(reply, error, "camera.webRtcFailed");
  }
});

app.post("/api/camera-popup/keep-alive", async (request, reply) => {
  const videoId = getActiveCameraPopupVideoId();
  if (!videoId) return reply.code(409).send({ error: translate("camera.noActivePopup") });
  try {
    await keepCameraWebRtcSessionAlive(videoId, (request.body as { streamId?: unknown } | undefined)?.streamId);
    return { kept: true };
  } catch (error) {
    return sendCameraError(reply, error, "camera.keepAliveFailed");
  }
});

// Image popup. Same managed Bearer tokens and replacement rules as the camera popup.
// The image is sent as base64 JSON, so this route accepts more than Fastify's default 1 MB body.
// See src/server/image-popup.ts.
const IMAGE_POPUP_BODY_LIMIT = 6 * 1024 * 1024;

app.get("/api/v1/image-popup", async (request, reply) => {
  if (!(await hasBearerToken(request))) return reply.code(401).send({ error: "A valid Bearer token is required." });
  return { active: getActiveImagePopup() !== null };
});

app.post("/api/v1/image-popup", { bodyLimit: IMAGE_POPUP_BODY_LIMIT }, async (request, reply) => {
  if (!(await hasBearerToken(request))) return reply.code(401).send({ error: "A valid Bearer token is required." });
  let input: ReturnType<typeof validateImagePopupInput>;
  try {
    input = validateImagePopupInput(request.body);
  } catch (error) {
    return reply.code(400).send({ error: error instanceof Error ? error.message : "Invalid image popup." });
  }
  // Only one popup is shown at a time, so an open camera popup is replaced.
  closeCameraPopup("replaced");
  return reply.code(201).send(showImagePopup(input));
});

app.delete("/api/v1/image-popup", async (request, reply) => {
  if (!(await hasBearerToken(request))) return reply.code(401).send({ error: "A valid Bearer token is required." });
  return { closed: closeImagePopup("api") };
});

app.get<{ Querystring: { id?: string } }>("/api/image-popup/image", async (request, reply) => {
  const id = request.query.id;
  const image = typeof id === "string" ? getActiveImagePopupImage(id) : null;
  if (!image) return reply.code(404).send({ error: translate("imagePopup.notFound") });
  return reply.header("Cache-Control", "no-store").type(image.contentType).send(image.data);
});

app.post("/api/image-popup/dismiss", async (request, reply) => {
  const id = (request.body as { id?: unknown } | undefined)?.id;
  if (typeof id !== "string" || !id) return reply.code(400).send({ error: translate("popup.idRequired") });
  return { closed: closeImagePopup("dismissed", id) };
});

const clientPath = join(process.cwd(), "dist/client");
if (existsSync(clientPath)) {
  // Standalone troubleshooting pages (public/troubleshooting). They are plain
  // HTML so they keep working when the React dashboard itself is broken.
  // Register each page explicitly; otherwise the SPA fallback serves index.html.
  const troubleshootingPages: Record<string, string> = {
    "/troubleshooting": "troubleshooting/index.html",
    "/troubleshooting/camera": "troubleshooting/camera/index.html",
  };
  for (const [route, file] of Object.entries(troubleshootingPages)) {
    app.get(route, async (_request, reply) => reply.redirect(route + "/"));
    app.get(route + "/", async (_request, reply) => {
      try {
        const html = await readFile(join(clientPath, file), "utf8");
        return reply.type("text/html; charset=utf-8").header("Cache-Control", "no-store").send(html);
      } catch {
        return reply.code(404).send({ error: "Troubleshooting page not found. Rebuild the dashboard image." });
      }
    });
  }

  // Serve Swagger UI explicitly before the SPA fallback. Without these routes,
  // /api-docs (especially without a trailing slash) falls through to index.html.
  app.get("/api-docs", async (_request, reply) => reply.redirect("/api-docs/"));
  app.get("/api-docs/", async (_request, reply) => {
    try {
      const swaggerHtml = await readFile(join(clientPath, "api-docs/index.html"), "utf8");
      return reply.type("text/html; charset=utf-8").send(swaggerHtml);
    } catch {
      return reply.code(404).send({ error: "Swagger UI assets not found. Rebuild the dashboard image." });
    }
  });

  await app.register(fastifyStatic, { root: clientPath });
  app.setNotFoundHandler((_request, reply) =>
    reply.sendFile("index.html")
  );
}

try {
  await initializeLocaleFiles();
  await initializeSettingsSessionSecret();
  if (!process.env.SETTINGS_PIN?.trim()) app.log.warn("SETTINGS_PIN is not set; the settings use the default PIN 12345. Set SETTINGS_PIN to change it.");
  await initializeApiNotificationExpiryMonitor(broadcastNotificationsUpdated);
  await app.listen({ port, host });
  const settings = await readDashboardSettings();
  await applyMdnsInstallationName(settings.installationName);
} catch (error) {
  app.log.error(error);
  process.exit(1);
}
