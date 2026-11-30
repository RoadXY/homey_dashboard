import { mkdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { LocalizedError } from "./messages.js";
import { writeFileAtomic } from "./atomic-file.js";

export type QuickActionType = "flow" | "device";
export type QuickActionBooleanMode = "on" | "off" | "toggle";
export type QuickAction = {
  id: string;
  name: string;
  icon: string;
  type: QuickActionType;
  flowId: string;
  flowType: "standard" | "advanced";
  deviceId: string;
  capabilityId: string;
  value: boolean | number | string | null;
  booleanMode: QuickActionBooleanMode;
};

const defaults: QuickAction[] = [
  { id: "qmusic", name: "", icon: "lightning-bolt", type: "flow", flowId: "", flowType: "standard", deviceId: "", capabilityId: "", value: null, booleanMode: "off" },
  { id: "foute-uur", name: "", icon: "lightning-bolt", type: "flow", flowId: "", flowType: "standard", deviceId: "", capabilityId: "", value: null, booleanMode: "off" },
  { id: "blinds", name: "", icon: "lightning-bolt", type: "flow", flowId: "", flowType: "standard", deviceId: "", capabilityId: "", value: null, booleanMode: "off" },
  { id: "birthday", name: "", icon: "lightning-bolt", type: "flow", flowId: "", flowType: "standard", deviceId: "", capabilityId: "", value: null, booleanMode: "off" },
  { id: "living-lights", name: "", icon: "lightning-bolt", type: "flow", flowId: "", flowType: "standard", deviceId: "", capabilityId: "", value: null, booleanMode: "off" },
  { id: "mood-lights", name: "", icon: "lightning-bolt", type: "flow", flowId: "", flowType: "standard", deviceId: "", capabilityId: "", value: null, booleanMode: "off" },
  { id: "tv", name: "", icon: "lightning-bolt", type: "flow", flowId: "", flowType: "standard", deviceId: "", capabilityId: "", value: null, booleanMode: "off" },
  { id: "bedtime", name: "", icon: "lightning-bolt", type: "flow", flowId: "", flowType: "standard", deviceId: "", capabilityId: "", value: null, booleanMode: "off" },
];

const settingsFile = join(process.env.DATA_DIR ?? join(process.cwd(), "data"), "dashboard-actions.json");
const validIds = new Set(defaults.map((item) => item.id));
const isValidMdiIconName = (value: string) => /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);

function normalizeAction(input: unknown, index: number): QuickAction {
  if (!input || typeof input !== "object") throw new LocalizedError("quickAction.invalidAction");
  const item = input as Partial<QuickAction>;
  if (typeof item.id !== "string" || !validIds.has(item.id)) throw new LocalizedError("quickAction.unknownAction");
  if (typeof item.name !== "string" || item.name.length > 40) throw new LocalizedError("quickAction.nameTooLong");
  if (typeof item.icon !== "string" || !isValidMdiIconName(item.icon)) throw new LocalizedError("quickAction.invalidIcon");
  if (item.type !== "flow" && item.type !== "device") throw new LocalizedError("quickAction.invalidActionType");
  if (item.flowType !== "standard" && item.flowType !== "advanced") throw new LocalizedError("quickAction.invalidFlowType");
  for (const key of ["flowId", "deviceId", "capabilityId"] as const) {
    if (typeof item[key] !== "string" || item[key]!.length > 128) throw new LocalizedError("quickAction.invalidHomeySelection");
  }
  if (item.value !== null && typeof item.value !== "boolean" && typeof item.value !== "number" && typeof item.value !== "string") {
    throw new LocalizedError("quickAction.invalidActionValue");
  }
  return {
    id: item.id, name: item.name.trim(), icon: item.icon, type: item.type,
    flowId: item.flowId ?? "", flowType: item.flowType,
    deviceId: item.deviceId ?? "", capabilityId: item.capabilityId ?? "", value: item.value ?? null,
    booleanMode: item.booleanMode === "on" || item.booleanMode === "off" || item.booleanMode === "toggle" ? item.booleanMode : item.value === true ? "on" : "off",
  };
}

export async function readQuickActions(): Promise<QuickAction[]> {
  try {
    const parsed = JSON.parse(await readFile(settingsFile, "utf8")) as unknown;
    if (!Array.isArray(parsed)) return defaults.map((item) => ({ ...item }));
    const byId = new Map<string, QuickAction>();
    for (const item of parsed) {
      try { const normalized = normalizeAction(item, byId.size); byId.set(normalized.id, normalized); } catch { /* Ignore invalid persisted entries and retain defaults. */ }
    }
    return defaults.map((item) => byId.get(item.id) ?? { ...item });
  } catch {
    return defaults.map((item) => ({ ...item }));
  }
}

export async function saveQuickActions(input: unknown): Promise<QuickAction[]> {
  if (!Array.isArray(input) || input.length !== defaults.length) throw new LocalizedError("quickAction.wrongCount");
  const actions = input.map(normalizeAction);
  if (new Set(actions.map((item) => item.id)).size !== defaults.length || defaults.some((item) => !actions.some((action) => action.id === item.id))) {
    throw new LocalizedError("quickAction.duplicates");
  }
  await mkdir(dirname(settingsFile), { recursive: true });
  await writeFileAtomic(settingsFile, JSON.stringify(actions, null, 2) + "\n");
  return actions;
}
