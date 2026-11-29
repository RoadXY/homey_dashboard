import { HomeyAPI } from "homey-api";
import { EventEmitter } from "node:events";
import { readHomeyConnectionConfig } from "./homey-connection.js";
import { LocalizedError, rememberHomeyLanguage, translate, type MessageKey } from "./messages.js";

type HomeyConnectionState = "not-connected" | "connecting" | "online" | "offline";

type HomeySnapshot = {
  state: HomeyConnectionState;
  checkedAt: string | null;
  error: string | null;
  deviceCount: number | null;
  zoneCount: number | null;
};

/** Error text is stored as a message key and translated when the status is read. */
type StoredHomeySnapshot = Omit<HomeySnapshot, "error"> & { error: MessageKey | null };

let api: Awaited<ReturnType<typeof HomeyAPI.createLocalAPI>> | null = null;
export const homeyRealtime = new EventEmitter();
let realtimeSetupFor: unknown = null;
let capabilitySubscriptions: Array<{ destroy: () => void }> = [];
let logicEventHandlers: Array<{ event: string; listener: (...args: any[]) => void }> = [];
let connectPromise: Promise<HomeySnapshot> | null = null;
let realtimeWatchdogStarted = false;
let snapshot: StoredHomeySnapshot = {
  state: "not-connected",
  checkedAt: null,
  error: null,
  deviceCount: null,
  zoneCount: null,
};

const dashboardDeviceIds = [
  "2c7a4148-1042-4dd5-80d4-81d07bcf66ed",
  "5f6616bc-e761-4462-a648-e3ed1f07e5c9",
  "2d5302a8-5be9-47ca-b858-59693523fd93",
  "42b24797-915e-4d2d-bbe9-c7ee7c6378b4",
  "a9cc989a-8672-4bb6-9da0-c0893a02d2f5",
  "ba9336e2-f4ed-417c-bba6-3fafb735e61a",
  "58f20a55-90b3-49cf-9af0-53a40f6e501c",
  "203a126c-1923-4857-abcb-6a727a133099",
  "6d68c7ba-411f-47c1-9624-2f61a7006795",
  "c7e68c38-1588-4c93-9db8-e854f4d251ab",
];

async function setupRealtimeSubscriptions(): Promise<void> {
  if (!api || realtimeSetupFor === api) return;
  const currentApi = api;
  for (const subscription of capabilitySubscriptions) subscription.destroy();
  capabilitySubscriptions = [];
  const previousLogicManager = currentApi.logic as unknown as {
    off: (event: string, listener: (...args: any[]) => void) => void;
  };
  for (const handler of logicEventHandlers) previousLogicManager.off(handler.event, handler.listener);
  logicEventHandlers = [];
  await Promise.all([currentApi.devices.connect(), currentApi.logic.connect()]);
  const devices = await currentApi.devices.getDevices();
  let subscriptions = 0;

  for (const deviceId of dashboardDeviceIds) {
    const device = (devices as Record<string, any>)[deviceId];
    if (!device || !Array.isArray(device.capabilities)) continue;
    for (const capabilityId of device.capabilities as string[]) {
      try {
        const instance = device.makeCapabilityInstance(capabilityId, (value: unknown) => {
          homeyRealtime.emit("update", {
            source: "device",
            deviceId,
            capabilityId,
            value,
            changedAt: new Date().toISOString(),
          });
        });
        capabilitySubscriptions.push(instance);
        subscriptions += 1;
      } catch (error) {
        // Unsupported or temporarily unavailable capabilities must not stop
        // the remaining subscriptions from being registered.
        console.warn("Homey realtime capability subscription failed", { deviceId, capabilityId, error });
      }
    }
  }

  const logicManager = currentApi.logic as unknown as {
    on: (event: string, listener: (variable: { id?: string; name?: string; type?: string; value?: unknown }) => void) => void;
  };
  const logicHandlers = [
    {
      event: "variable.update",
      listener: (variable: { id?: string; name?: string; value?: unknown }) => homeyRealtime.emit("update", {
        source: "logic", variableId: variable.id, variableName: variable.name,
        value: variable.value, changedAt: new Date().toISOString(),
      }),
    },
    {
      event: "variable.create",
      listener: (variable: { name?: string }) => homeyRealtime.emit("update", {
        source: "logic", variableName: variable.name, changedAt: new Date().toISOString(),
      }),
    },
    {
      event: "variable.delete",
      listener: (variable: { name?: string }) => homeyRealtime.emit("update", {
        source: "logic", variableName: variable.name, changedAt: new Date().toISOString(),
      }),
    },
  ];
  for (const handler of logicHandlers) {
    logicManager.on(handler.event, handler.listener);
    logicEventHandlers.push(handler);
  }

  realtimeSetupFor = currentApi;
  homeyRealtime.emit("connected", { subscriptions, changedAt: new Date().toISOString() });
}

export function getHomeyStatus(): HomeySnapshot {
  return { ...snapshot, error: snapshot.error ? translate(snapshot.error) : null };
}

function normalizeHomeyApiAddress(address: string): string {
  const value = address.trim();
  return value.toLowerCase().startsWith("http://") || value.toLowerCase().startsWith("https://") ? value : `http://${value}`;
}

/** Local Homey API base URL and token from the stored connection settings (server-side only). */
export async function getHomeyConnectionConfig(): Promise<{ address: string | undefined; token: string | undefined }> {
  const { address, token } = await readHomeyConnectionConfig();
  return { address: address ? normalizeHomeyApiAddress(address) : undefined, token: token || undefined };
}

/** Returns the connected Homey API client, connecting first when necessary. */
export async function requireHomeyApi(): Promise<NonNullable<typeof api>> {
  if (!api || snapshot.state !== "online") await connectHomey();
  if (!api || snapshot.state !== "online") throw new LocalizedError("homey.notConnected");
  return api;
}

async function connectHomeyInternal(): Promise<HomeySnapshot> {
  const { address, token } = await readHomeyConnectionConfig();

  if (!address || !token) {
    snapshot = {
      state: "not-connected",
      checkedAt: new Date().toISOString(),
      error: null,
      deviceCount: null,
      zoneCount: null,
    };
    return getHomeyStatus();
  }

  snapshot = { ...snapshot, state: "connecting", error: null };

  try {
    api = await HomeyAPI.createLocalAPI({ address: normalizeHomeyApiAddress(address), token, debug: null });
    const [devices, zones] = await Promise.all([
      api.devices.getDevices(),
      api.zones.getZones(),
    ]);

    snapshot = {
      state: "online",
      checkedAt: new Date().toISOString(),
      error: null,
      deviceCount: Object.keys(devices).length,
      zoneCount: Object.keys(zones).length,
    };
    // Refresh the cached Homey language so messages follow it without a request per error.
    await getHomeyLanguage();
    // The REST API connection is the source of truth for Homey availability.
    // Realtime subscriptions are optional and must not turn a working API
    // connection into an offline state when their WebSocket setup fails.
    try {
      await setupRealtimeSubscriptions();
    } catch (error) {
      console.warn("Homey connected, but realtime subscriptions could not be initialized", error);
    }
    startRealtimeWatchdog();
  } catch (error) {
    api = null;
    snapshot = {
      state: "offline",
      checkedAt: new Date().toISOString(),
      error: "homey.connectFailed",
      deviceCount: null,
      zoneCount: null,
    };
  }

  return getHomeyStatus();
}

export function connectHomey(): Promise<HomeySnapshot> {
  if (connectPromise) return connectPromise;
  connectPromise = connectHomeyInternal().finally(() => {
    connectPromise = null;
  });
  return connectPromise;
}

/**
 * Force a fresh connection using the configuration currently persisted on disk.
 * Wait for any startup/watchdog attempt to finish first so it cannot cause this
 * request to reuse a stale connection attempt for the previous Homey address.
 */
export async function reconnectHomey(): Promise<HomeySnapshot> {
  const pending = connectPromise;
  if (pending) await pending.catch(() => undefined);
  return connectHomey();
}

function startRealtimeWatchdog(): void {
  if (realtimeWatchdogStarted) return;
  realtimeWatchdogStarted = true;
  const timer = setInterval(async () => {
    if (!api || snapshot.state !== "online") {
      await connectHomey().catch(() => undefined);
      return;
    }
    const managers = api as unknown as {
      devices: { isConnected: () => boolean };
      logic: { isConnected: () => boolean };
    };
    if (!managers.devices.isConnected() || !managers.logic.isConnected()) {
      realtimeSetupFor = null;
      try {
        await setupRealtimeSubscriptions();
      } catch (error) {
        // Keep the REST/API connection online; the watchdog will retry the
        // realtime subscriptions on its next pass.
        console.warn("Homey realtime subscription retry failed", error);
      }
    }
  }, 15_000);
  timer.unref();
}

export async function getHomeyInventory() {
  if (!api || snapshot.state !== "online") {
    await connectHomey();
  }

  if (!api || snapshot.state !== "online") {
    throw new LocalizedError("homey.notConnectedCheckSettings");
  }

  const [devices, zones] = await Promise.all([
    api.devices.getDevices(),
    api.zones.getZones(),
  ]);

  const zoneList = Object.values(zones).map((zone) => {
    const item = zone as unknown as Record<string, unknown>;
    return { id: item.id, name: item.name, parent: item.parent };
  });

  const deviceList = Object.values(devices).map((device) => {
    const item = device as unknown as Record<string, unknown>;
    return {
      id: item.id,
      name: item.name,
      zone: item.zone,
      class: item.class,
      available: item.available,
      capabilities: item.capabilities,
    };
  });

  return {
    retrievedAt: new Date().toISOString(),
    counts: { devices: deviceList.length, zones: zoneList.length },
    zones: zoneList,
    devices: deviceList,
  };
}

export async function getHomeyDeviceReadings(deviceIds: string[]) {
  if (!api || snapshot.state !== "online") {
    await connectHomey();
  }

  if (!api || snapshot.state !== "online") {
    throw new LocalizedError("homey.notConnected");
  }

  const devices = await api.devices.getDevices();
  const results = await Promise.all(deviceIds.map(async (id) => {
    const device = (devices as Record<string, unknown>)[id] as Record<string, unknown> | undefined;
    if (!device) return { id, error: translate("homey.deviceNotFound") };

    const capabilities = Array.isArray(device.capabilities) ? device.capabilities as string[] : [];
    const weatherCapabilities = new Set([
      "forecast_time",
      "description",
      "measure_temperature",
      "measure_temperature_feelslike",
      "measure_temperature_min",
      "measure_temperature_max",
      "measure_humidity",
      "measure_pressure",
      "measure_cloudiness",
      "measure_visibility",
      "measure_wind_combined",
      "measure_wind_strength",
      "measure_rain",
      "measure_snow",
      "sunrise",
      "sunset",
      "conditioncode",
      "conditioncode_detail",
      "conditioncode_text",
      "measure_wind_angle",
      "measure_wind_direction_string",
      "measure_windstrength_beaufort",
    ]);
    const isWeatherDevice = id === "c7e68c38-1588-4c93-9db8-e854f4d251ab";
    const selectedCapabilities = capabilities.filter((capability) =>
      isWeatherDevice
        ? weatherCapabilities.has(capability)
        : capability === "measure_temperature" || capability === "measure_temperature_feelslike"
    );

    const readings = await Promise.all(selectedCapabilities.map(async (capabilityId) => {
      try {
        const value = await api!.devices.getCapabilityValue({ deviceId: id, capabilityId });
        return { capabilityId, value };
      } catch {
        return { capabilityId, value: null };
      }
    }));

    return {
      id,
      name: device.name,
      zone: device.zone,
      available: device.available,
      readings,
    };
  }));

  return { retrievedAt: new Date().toISOString(), devices: results };
}


export async function getHomeyLogicVariables(variableNames: string[]) {
  if (!api || snapshot.state !== "online") await connectHomey();
  if (!api || snapshot.state !== "online") throw new LocalizedError("homey.notConnected");
  const variables = await api.logic.getVariables();
  const wanted = new Set(variableNames);
  const variableList = Object.values(variables as Record<string, { id: string; name: string; type: string; value: unknown }>);
  return {
    retrievedAt: new Date().toISOString(),
    variables: variableList.filter((variable) => wanted.has(variable.name)).map((variable) => ({
      id: variable.id, name: variable.name, type: variable.type, value: variable.value,
    })),
  };
}

export async function getHomeyDeviceCapabilityValues(
  sources: Array<{ deviceId: string; capabilityId: string }>
) {
  if (!api || snapshot.state !== "online") {
    await connectHomey();
  }

  if (!api || snapshot.state !== "online") {
    throw new LocalizedError("homey.notConnected");
  }

  const devices = await api.devices.getDevices();
  return {
    retrievedAt: new Date().toISOString(),
    readings: await Promise.all(sources.map(async ({ deviceId, capabilityId }) => {
      const device = (devices as Record<string, any>)[deviceId];
      if (!device) return { deviceId, capabilityId, available: false, error: "device_missing" };
      if (device.available === false) return { deviceId, capabilityId, available: false, error: "device_unavailable" };
      if (!Array.isArray(device.capabilities) || !device.capabilities.includes(capabilityId)) {
        return { deviceId, capabilityId, available: device.available !== false, error: "capability_missing" };
      }
      try {
        const value = await api!.devices.getCapabilityValue({ deviceId, capabilityId });
        return { deviceId, capabilityId, available: device.available !== false, value };
      } catch {
        return { deviceId, capabilityId, available: device.available !== false, error: "value_unavailable" };
      }
    })),
  };
}

export async function getHomeyLanguage(): Promise<string | null> {
  if (!api || snapshot.state !== "online") return null;
  try {
    const result = await api.i18n.getOptionLanguage() as unknown;
    let language: string | null = null;
    if (typeof result === "string") {
      language = result;
    } else if (result && typeof result === "object") {
      const value = (result as { value?: unknown; language?: unknown }).value ?? (result as { language?: unknown }).language;
      language = typeof value === "string" ? value : null;
    }
    rememberHomeyLanguage(language);
    return language;
  } catch (error) {
    console.warn("Could not read the Homey language; check homey.system.readonly.", error);
    return null;
  }
}


export async function getQuickActionCatalog() {
  if (!api || snapshot.state !== "online") await connectHomey();
  if (!api || snapshot.state !== "online") throw new LocalizedError("homey.notConnected");

  // Fetch each Homey manager independently. A failure in Advanced Flow must
  // not hide standard Flows and devices (and vice versa).
  const [devicesResult, flowsResult, advancedFlowsResult] = await Promise.allSettled([
    api.devices.getDevices(),
    api.flow.getFlows(),
    api.flow.getAdvancedFlows(),
  ]);
  const warnings: string[] = [];
  const devices = devicesResult.status === "fulfilled" ? devicesResult.value : {};
  const flows = flowsResult.status === "fulfilled" ? flowsResult.value : {};
  const advancedFlows = advancedFlowsResult.status === "fulfilled" ? advancedFlowsResult.value : {};

  if (devicesResult.status === "rejected") {
    console.warn("Homey devices could not be loaded:", devicesResult.reason);
    warnings.push(translate("quickAction.devicesUnavailable"));
  }
  if (flowsResult.status === "rejected") {
    console.warn("Homey Flows could not be loaded:", flowsResult.reason);
    warnings.push(translate("quickAction.flowsUnavailable"));
  }
  if (advancedFlowsResult.status === "rejected") {
    console.warn("Advanced Flows could not be loaded:", advancedFlowsResult.reason);
    warnings.push(translate("quickAction.advancedFlowsUnavailable"));
  }

  const deviceList = Object.values(devices as Record<string, any>).map((device: any) => {
    const capabilities = Array.isArray(device.capabilities) ? device.capabilities as string[] : [];
    const capabilityList = capabilities.flatMap((id) => {
      const descriptor = device.capabilitiesObj?.[id] as Record<string, any> | undefined;
      if (!descriptor || descriptor.setable !== true) return [];
      const type = typeof descriptor.type === "string" ? descriptor.type : "unknown";
      if (!["boolean", "number", "string", "enum"].includes(type)) return [];
      let value: unknown = null;
      try { value = device.capabilitiesObj?.[id]?.value ?? null; } catch { /* current value is optional */ }
      return [{
        id, title: typeof descriptor.title === "string" ? descriptor.title : id,
        type, min: typeof descriptor.min === "number" ? descriptor.min : null,
        max: typeof descriptor.max === "number" ? descriptor.max : null,
        step: typeof descriptor.step === "number" ? descriptor.step : null,
        units: typeof descriptor.units === "string" ? descriptor.units : "",
        values: Array.isArray(descriptor.values) ? descriptor.values.map((item: any) => ({
          id: String(item.id ?? item.value ?? ""), title: String(item.title ?? item.label ?? item.id ?? item.value ?? ""),
        })) : [],
        value,
      }];
    });
    return { id: String(device.id), name: String(device.name ?? translate("homey.unknownDevice")), zone: String(device.zone ?? ""), available: device.available !== false, capabilities: capabilityList };
  }).filter((device) => device.capabilities.length > 0);

  const flowList = [
    ...Object.values(flows as Record<string, any>).map((flow: any) => ({ id: String(flow.id), name: String(flow.name ?? translate("homey.unnamedFlow")), type: "standard" as const, enabled: flow.enabled !== false, icon: typeof flow.icon === "string" && flow.icon.length <= 8 ? flow.icon : undefined })),
    ...Object.values(advancedFlows as Record<string, any>).map((flow: any) => ({ id: String(flow.id), name: String(flow.name ?? translate("homey.unnamedAdvancedFlow")), type: "advanced" as const, enabled: flow.enabled !== false, icon: typeof flow.icon === "string" && flow.icon.length <= 8 ? flow.icon : undefined })),
  ].filter((flow) => flow.enabled).sort((a, b) => a.name.localeCompare(b.name));

  return { retrievedAt: new Date().toISOString(), devices: deviceList, flows: flowList, warnings };
}

export async function getQuickActionStatuses(actions: Array<{ id: string; type: "flow" | "device"; deviceId: string; capabilityId: string }>): Promise<Record<string, boolean | null>> {
  if (!api || snapshot.state !== "online") await connectHomey();
  if (!api || snapshot.state !== "online") throw new LocalizedError("homey.notConnected");
  const devices = await api.devices.getDevices() as Record<string, any>;
  const statuses: Record<string, boolean | null> = {};
  for (const action of actions) {
    if (action.type !== "device" || !action.deviceId || !action.capabilityId) continue;
    const device = devices[action.deviceId];
    if (!device || device.available === false || !Array.isArray(device.capabilities) || !device.capabilities.includes(action.capabilityId)) {
      statuses[action.id] = null;
      continue;
    }
    const descriptor = device.capabilitiesObj?.[action.capabilityId] as Record<string, any> | undefined;
    if (descriptor?.type !== "boolean") {
      statuses[action.id] = null;
      continue;
    }
    try {
      const value = await api!.devices.getCapabilityValue({ deviceId: action.deviceId, capabilityId: action.capabilityId });
      statuses[action.id] = typeof value === "boolean" ? value : null;
    } catch {
      statuses[action.id] = null;
    }
  }
  return statuses;
}

export async function executeQuickAction(input: {
  type: "flow" | "device"; flowId?: string; flowType?: "standard" | "advanced";
  deviceId?: string; capabilityId?: string; value?: unknown; booleanMode?: "on" | "off" | "toggle";
}) {
  if (!api || snapshot.state !== "online") await connectHomey();
  if (!api || snapshot.state !== "online") throw new LocalizedError("homey.notConnected");
  if (input.type === "flow") {
    if (!input.flowId || (input.flowType !== "standard" && input.flowType !== "advanced")) throw new LocalizedError("quickAction.flowConfigMissing");
    if (input.flowType === "standard") {
      const flows = await api.flow.getFlows() as Record<string, any>;
      if (!flows[input.flowId] || flows[input.flowId].enabled === false) throw new LocalizedError("quickAction.flowUnavailable");
      await api.flow.triggerFlow({ id: input.flowId });
    } else {
      const flows = await api.flow.getAdvancedFlows() as Record<string, any>;
      if (!flows[input.flowId] || flows[input.flowId].enabled === false) throw new LocalizedError("quickAction.advancedFlowUnavailable");
      await api.flow.triggerAdvancedFlow({ id: input.flowId });
    }
    return { executed: true, type: "flow" };
  }
  if (input.type !== "device" || !input.deviceId || !input.capabilityId) throw new LocalizedError("quickAction.deviceConfigMissing");
  const devices = await api.devices.getDevices() as Record<string, any>;
  const device = devices[input.deviceId];
  if (!device) throw new LocalizedError("quickAction.deviceMissing");
  if (device.available === false) throw new LocalizedError("quickAction.deviceUnavailable");
  if (!Array.isArray(device.capabilities) || !device.capabilities.includes(input.capabilityId)) throw new LocalizedError("quickAction.capabilityUnsupported");
  const descriptor = device.capabilitiesObj?.[input.capabilityId] as Record<string, any> | undefined;
  if (!descriptor || descriptor.setable !== true) throw new LocalizedError("quickAction.capabilityNotSettable");
  const type = descriptor.type;
  let value = input.value;
  if (type === "boolean") {
    if (input.booleanMode === "toggle") {
      const currentValue = await api.devices.getCapabilityValue({ deviceId: input.deviceId, capabilityId: input.capabilityId });
      if (typeof currentValue !== "boolean") throw new LocalizedError("quickAction.toggleStateUnknown");
      value = !currentValue;
    } else if (input.booleanMode === "on") value = true;
    else if (input.booleanMode === "off") value = false;
    else if (typeof value !== "boolean") throw new LocalizedError("quickAction.booleanValueRequired");
  }
  if (type === "number") {
    if (typeof value !== "number" || !Number.isFinite(value)) throw new LocalizedError("quickAction.numberInvalid");
    if (typeof descriptor.min === "number" && value < descriptor.min) throw new LocalizedError("quickAction.belowMinimum");
    if (typeof descriptor.max === "number" && value > descriptor.max) throw new LocalizedError("quickAction.aboveMaximum");
  }
  if (type === "enum") {
    const allowed = Array.isArray(descriptor.values) ? descriptor.values.map((item: any) => String(item.id ?? item.value ?? "")) : [];
    if (typeof value !== "string" || !allowed.includes(value)) throw new LocalizedError("quickAction.enumInvalid");
  }
  if (type === "string" && typeof value !== "string") throw new LocalizedError("quickAction.textRequired");
  if (!["boolean", "number", "enum", "string"].includes(type)) throw new LocalizedError("quickAction.typeUnsupported");
  if (type === "boolean" && typeof value !== "boolean") throw new LocalizedError("quickAction.booleanInvalid");
  await (device as any).setCapabilityValue({ capabilityId: input.capabilityId, value });
  const confirmedValue = type === "boolean"
    ? await api.devices.getCapabilityValue({ deviceId: input.deviceId, capabilityId: input.capabilityId })
    : value;
  return { executed: true, type: "device", value: confirmedValue };
}


export async function getMeasurementSourceCatalog() {
  if (!api || snapshot.state !== "online") await connectHomey();
  if (!api || snapshot.state !== "online") throw new LocalizedError("homey.notConnected");
  const [devices, zones, variables] = await Promise.all([
    api.devices.getDevices(), api.zones.getZones(), api.logic.getVariables(),
  ]);
  const zoneList = Object.values(zones as Record<string, any>).map((zone: any) => ({
    id: String(zone.id), name: String(zone.name ?? translate("homey.defaultZoneName")), parent: typeof zone.parent === "string" ? zone.parent : null,
  }));
  const deviceList = Object.values(devices as Record<string, any>).flatMap((device: any) => {
    const capabilities = Array.isArray(device.capabilities) ? device.capabilities as string[] : [];
    const numeric = capabilities.flatMap(capabilityId => {
      const descriptor = device.capabilitiesObj?.[capabilityId] as Record<string, any> | undefined;
      if (descriptor?.type !== "number") return [];
      return [{
        id: capabilityId,
        title: typeof descriptor.title === "string" ? descriptor.title : capabilityId,
        units: typeof descriptor.units === "string" ? descriptor.units : "",
        decimals: Number.isInteger(descriptor.decimals) && descriptor.decimals >= 0 && descriptor.decimals <= 6 ? descriptor.decimals : null,
      }];
    });
    if (!numeric.length) return [];
    return [{
      id: String(device.id), name: String(device.name ?? translate("homey.unknownDevice")),
      zone: typeof device.zone === "string" ? device.zone : null,
      available: device.available !== false, capabilities: numeric,
    }];
  });
  const logicList = Object.values(variables as Record<string, any>).flatMap((variable: any) => {
    if (variable.type !== "number" || typeof variable.value !== "number" || !Number.isFinite(variable.value)) return [];
    return [{ id: String(variable.id), name: String(variable.name ?? translate("homey.defaultVariableName")), type: "number" }];
  }).sort((a, b) => a.name.localeCompare(b.name));
  return { retrievedAt: new Date().toISOString(), zones: zoneList, devices: deviceList, variables: logicList };
}


/** Read-only source catalog for the notification Blockly editor. */
export async function getNotificationSourceCatalog() {
  if (!api || snapshot.state !== "online") await connectHomey();
  if (!api || snapshot.state !== "online") throw new LocalizedError("homey.notConnected");

  const [devices, zones, variables] = await Promise.all([
    api.devices.getDevices(), api.zones.getZones(), api.logic.getVariables(),
  ]);
  const zoneList = Object.values(zones as Record<string, any>).map((zone: any) => ({
    id: String(zone.id), name: String(zone.name ?? translate("homey.defaultZoneName")),
    parent: typeof zone.parent === "string" ? zone.parent : null,
  }));
  const deviceList = Object.values(devices as Record<string, any>).flatMap((device: any) => {
    const capabilities = Array.isArray(device.capabilities) ? device.capabilities as string[] : [];
    const supported = capabilities.flatMap(capabilityId => {
      const descriptor = device.capabilitiesObj?.[capabilityId] as Record<string, any> | undefined;
      if (!descriptor) return [];
      const units = typeof descriptor.units === "string" ? descriptor.units : "";
      // Homey capability metadata can expose an inconsistent boolean type for
      // measured values. A physical unit (°C, %, ppm, W, etc.) is authoritative:
      // a capability with a unit must be compared as a number.
      const declaredType = descriptor.type;
      const type = units.trim() ? "number" : declaredType;
      if (type !== "number" && type !== "boolean" && type !== "string") return [];
      return [{
        id: capabilityId,
        title: typeof descriptor.title === "string" ? descriptor.title : capabilityId,
        type,
        units,
      }];
    });
    if (!supported.length) return [];
    return [{
      id: String(device.id), name: String(device.name ?? translate("homey.unknownDevice")),
      zone: typeof device.zone === "string" ? device.zone : null,
      available: device.available !== false, capabilities: supported,
    }];
  }).sort((a, b) => a.name.localeCompare(b.name));

  const logicList = Object.values(variables as Record<string, any>).flatMap((variable: any) => {
    if (variable.type !== "number" && variable.type !== "boolean" && variable.type !== "string") return [];
    if (variable.type === "number" && (typeof variable.value !== "number" || !Number.isFinite(variable.value))) return [];
    if (variable.type === "boolean" && typeof variable.value !== "boolean") return [];
    if (variable.type === "string" && typeof variable.value !== "string") return [];
    return [{ id: String(variable.id), name: String(variable.name ?? translate("homey.defaultVariableName")), type: variable.type }];
  }).sort((a, b) => a.name.localeCompare(b.name));

  return { retrievedAt: new Date().toISOString(), zones: zoneList, devices: deviceList, variables: logicList };
}

export async function getMeasurementTileValues(tiles: Array<{ id: string; source: { type: "device"; deviceId: string; capabilityId: string } | { type: "logic"; variableId: string } | null }>) {
  if (!api || snapshot.state !== "online") await connectHomey();
  if (!api || snapshot.state !== "online") throw new LocalizedError("homey.notConnected");
  const [devices, variables] = await Promise.all([api.devices.getDevices(), api.logic.getVariables()]);
  const deviceMap = devices as Record<string, any>;
  const variableMap = variables as Record<string, any>;
  const values = await Promise.all(tiles.map(async tile => {
    if (!tile.source) return { id: tile.id, value: null, units: "", decimals: null, available: false };
    if (tile.source.type === "logic") {
      const variable = variableMap[tile.source.variableId];
      const value = variable?.value;
      return { id: tile.id, value: typeof value === "number" && Number.isFinite(value) ? value : null, units: "", decimals: null, available: typeof value === "number" && Number.isFinite(value) };
    }
    const device = deviceMap[tile.source.deviceId];
    const descriptor = device?.capabilitiesObj?.[tile.source.capabilityId] as Record<string, any> | undefined;
    if (!device || device.available === false || !Array.isArray(device.capabilities) || !device.capabilities.includes(tile.source.capabilityId) || descriptor?.type !== "number") {
      return { id: tile.id, value: null, units: "", decimals: null, available: false };
    }
    try {
      const raw = await api!.devices.getCapabilityValue({ deviceId: tile.source.deviceId, capabilityId: tile.source.capabilityId });
      return {
        id: tile.id, value: typeof raw === "number" && Number.isFinite(raw) ? raw : null,
        units: typeof descriptor.units === "string" ? descriptor.units : "",
        decimals: Number.isInteger(descriptor.decimals) && descriptor.decimals >= 0 && descriptor.decimals <= 6 ? descriptor.decimals : null,
        available: typeof raw === "number" && Number.isFinite(raw),
      };
    } catch {
      return { id: tile.id, value: null, units: typeof descriptor.units === "string" ? descriptor.units : "", decimals: null, available: false };
    }
  }));
  return { retrievedAt: new Date().toISOString(), values };
}

/** Read Logic variables by stable Homey IDs (used by notification schema v2). */
export async function getHomeyLogicVariablesByIds(variableIds: string[]) {
  if (!api || snapshot.state !== "online") {
    await connectHomey();
  }

  if (!api || snapshot.state !== "online") {
    throw new LocalizedError("homey.notConnected");
  }

  const variables = await api.logic.getVariables();
  const wanted = new Set(variableIds);
  type HomeyLogicVariable = {
    id: string;
    name: string;
    type: string;
    value: unknown;
  };
  const variableList = Object.values(
    variables as Record<string, HomeyLogicVariable>
  );

  return {
    retrievedAt: new Date().toISOString(),
    variables: variableList
      .filter((variable) => wanted.has(variable.id))
      .map((variable) => ({
        id: variable.id,
        name: variable.name,
        type: variable.type,
        value: variable.value,
      })),
  };
}



/** Source catalog for weather settings; includes numeric and text capabilities. */
export async function getWeatherSourceCatalog() {
  if (!api || snapshot.state !== "online") await connectHomey();
  if (!api || snapshot.state !== "online") throw new LocalizedError("homey.notConnected");
  const [devices, zones, variables] = await Promise.all([
    api.devices.getDevices(), api.zones.getZones(), api.logic.getVariables(),
  ]);
  const zoneList = Object.values(zones as Record<string, any>).map((zone: any) => ({
    id: String(zone.id), name: String(zone.name ?? translate("homey.defaultZoneName")),
    parent: typeof zone.parent === "string" ? zone.parent : null,
  }));
  const deviceList = Object.values(devices as Record<string, any>).flatMap((device: any) => {
    const capabilities = Array.isArray(device.capabilities) ? device.capabilities as string[] : [];
    const supported = capabilities.flatMap(capabilityId => {
      const descriptor = device.capabilitiesObj?.[capabilityId] as Record<string, any> | undefined;
      if (!descriptor || !["number", "string", "boolean"].includes(descriptor.type)) return [];
      return [{
        id: capabilityId,
        title: typeof descriptor.title === "string" ? descriptor.title : capabilityId,
        type: descriptor.type as "number" | "string" | "boolean",
        units: typeof descriptor.units === "string" ? descriptor.units : "",
      }];
    });
    if (!supported.length) return [];
    return [{
      id: String(device.id), name: String(device.name ?? translate("homey.unknownDevice")),
      zone: typeof device.zone === "string" ? device.zone : null,
      available: device.available !== false, capabilities: supported,
    }];
  }).sort((a, b) => a.name.localeCompare(b.name));
  const logicList = Object.values(variables as Record<string, any>).flatMap((variable: any) => {
    if (!["number", "string", "boolean"].includes(variable.type)) return [];
    return [{ id: String(variable.id), name: String(variable.name ?? translate("homey.defaultVariableName")), type: variable.type }];
  }).sort((a, b) => a.name.localeCompare(b.name));
  return { retrievedAt: new Date().toISOString(), zones: zoneList, devices: deviceList, variables: logicList };
}

/** Read the currently configured weather sources without making external API calls. */
export async function getWeatherSourceValues(settings: { sources: Record<string, ({ type: "device"; deviceId: string; capabilityId: string } | { type: "logic"; variableId: string } | null)> }) {
  if (!api || snapshot.state !== "online") await connectHomey();
  if (!api || snapshot.state !== "online") throw new LocalizedError("homey.notConnected");
  const [devices, variables] = await Promise.all([api.devices.getDevices(), api.logic.getVariables()]);
  const deviceMap = devices as Record<string, any>;
  const variableMap = variables as Record<string, any>;
  const entries = await Promise.all(Object.entries(settings.sources).map(async ([id, source]) => {
    if (!source) return [id, { value: null, units: "", available: false }] as const;
    if (source.type === "logic") {
      const variable = variableMap[source.variableId];
      const value = variable?.value;
      const available = variable && (["string", "number", "boolean"].includes(typeof value));
      return [id, { value: available ? value : null, units: "", available: Boolean(available) }] as const;
    }
    const device = deviceMap[source.deviceId];
    const descriptor = device?.capabilitiesObj?.[source.capabilityId] as Record<string, any> | undefined;
    if (!device || device.available === false || !Array.isArray(device.capabilities) || !device.capabilities.includes(source.capabilityId) || !descriptor) {
      return [id, { value: null, units: "", available: false }] as const;
    }
    try {
      const value = await api!.devices.getCapabilityValue({ deviceId: source.deviceId, capabilityId: source.capabilityId });
      const available = value !== null && value !== undefined && ["string", "number", "boolean"].includes(typeof value);
      return [id, { value: available ? value : null, units: typeof descriptor.units === "string" ? descriptor.units : "", available: Boolean(available) }] as const;
    } catch {
      return [id, { value: null, units: typeof descriptor.units === "string" ? descriptor.units : "", available: false }] as const;
    }
  }));
  return { retrievedAt: new Date().toISOString(), values: Object.fromEntries(entries) };
}
