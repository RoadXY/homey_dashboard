import { mkdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { createOrLoadInstallationIdentity, isValidInstallationName } from "./mdns.js";
import { LocalizedError, rememberDashboardLanguageSetting } from "./messages.js";
import { writeFileAtomic } from "./atomic-file.js";

export const notificationTimeoutOptions = ["never", "1", "2", "5", "10", "30", "60", "300", "900", "1800"] as const;
export type NotificationTimeout = typeof notificationTimeoutOptions[number];

export type DashboardSettings = {
  language: string;
  dateFormat: string;
  timeFormat: "24h" | "12h";
  firstDayOfWeek: "monday" | "sunday";
  notificationTimeout: NotificationTimeout;
  installationName: string;
  tutorialCompleted: boolean;
};

export const defaultSettings: DashboardSettings = {
  language: "automatic",
  dateFormat: "short",
  timeFormat: "24h",
  firstDayOfWeek: "monday",
  notificationTimeout: "never",
  installationName: "Simple Dashboard",
  tutorialCompleted: false,
};

const settingsFile = join(process.env.DATA_DIR ?? join(process.cwd(), "data"), "settings.json");

export async function readDashboardSettings(): Promise<DashboardSettings> {
  const identity = await createOrLoadInstallationIdentity(process.env.DATA_DIR ?? join(process.cwd(), "data"));
  let parsed: Partial<DashboardSettings> = {};
  try {
    parsed = JSON.parse(await readFile(settingsFile, "utf8")) as Partial<DashboardSettings>;
  } catch {
    // First startup or an older settings file: use the persisted installation identity.
  }
  const language = typeof parsed.language === "string" ? parsed.language : defaultSettings.language;
  rememberDashboardLanguageSetting(language);
  return {
    language,
    dateFormat: typeof parsed.dateFormat === "string" ? parsed.dateFormat : defaultSettings.dateFormat,
    timeFormat: parsed.timeFormat === "12h" ? "12h" : "24h",
    firstDayOfWeek: parsed.firstDayOfWeek === "sunday" ? "sunday" : "monday",
    notificationTimeout: notificationTimeoutOptions.includes(parsed.notificationTimeout as NotificationTimeout) ? parsed.notificationTimeout as NotificationTimeout : defaultSettings.notificationTimeout,
    installationName: isValidInstallationName(parsed.installationName) ? parsed.installationName.trim().replace(/\s+/g, " ") : identity.name,
    tutorialCompleted: parsed.tutorialCompleted === true,
  };
}

export async function saveDashboardSettings(input: unknown): Promise<DashboardSettings> {
  if (!input || typeof input !== "object") throw new LocalizedError("settings.invalidSettings");
  const value = input as Partial<DashboardSettings>;
  if (typeof value.language !== "string" || !(value.language === "automatic" || /^[a-z]{2}(-[A-Z]{2})?$/.test(value.language))) {
    throw new LocalizedError("settings.invalidLanguage");
  }
  if (typeof value.dateFormat !== "string" || !["short", "iso", "long"].includes(value.dateFormat)) {
    throw new LocalizedError("settings.invalidDateFormat");
  }
  if (value.timeFormat !== "12h" && value.timeFormat !== "24h") throw new LocalizedError("settings.invalidTimeFormat");
  if (value.firstDayOfWeek !== "monday" && value.firstDayOfWeek !== "sunday") throw new LocalizedError("settings.invalidFirstDayOfWeek");
  if (!notificationTimeoutOptions.includes(value.notificationTimeout as NotificationTimeout)) throw new LocalizedError("settings.invalidNotificationTimeout");
  if (!isValidInstallationName(value.installationName)) throw new LocalizedError("settings.invalidInstallationName");
  // The tutorial flag is kept when a save does not mention it (for example an older page).
  const tutorialCompleted = typeof value.tutorialCompleted === "boolean" ? value.tutorialCompleted : (await readDashboardSettings()).tutorialCompleted;
  const settings: DashboardSettings = {
    tutorialCompleted,
    language: value.language,
    dateFormat: value.dateFormat,
    timeFormat: value.timeFormat,
    firstDayOfWeek: value.firstDayOfWeek,
    notificationTimeout: value.notificationTimeout as NotificationTimeout,
    installationName: value.installationName.trim().replace(/\s+/g, " "),
  };
  await mkdir(dirname(settingsFile), { recursive: true });
  await writeFileAtomic(settingsFile, JSON.stringify(settings, null, 2) + "\n");
  rememberDashboardLanguageSetting(settings.language);
  return settings;
}
