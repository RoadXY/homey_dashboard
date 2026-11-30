import { mkdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { LocalizedError } from "./messages.js";
import { writeFileAtomic } from "./atomic-file.js";

export type MeasurementTileSource =
  | { type: "device"; deviceId: string; capabilityId: string }
  | { type: "logic"; variableId: string };
export type MeasurementTile = { id: string; name: string; source: MeasurementTileSource | null };
export type MeasurementTileCount = 2 | 4 | 6;
export type MeasurementTileSettings = { count: MeasurementTileCount; tiles: MeasurementTile[] };

const defaults: MeasurementTile[] = [
  { id: "measurement-1", name: "Woonkamer", source: null },
  { id: "measurement-2", name: "Keuken", source: null },
  { id: "measurement-3", name: "Meetwaarde 3", source: null },
  { id: "measurement-4", name: "Meetwaarde 4", source: null },
  { id: "measurement-5", name: "Meetwaarde 5", source: null },
  { id: "measurement-6", name: "Meetwaarde 6", source: null },
];
const file = join(process.env.DATA_DIR ?? join(process.cwd(), "data"), "measurement-tiles.json");

function normalizeSource(input: unknown): MeasurementTileSource | null {
  if (input === null || input === undefined) return null;
  if (!input || typeof input !== "object") throw new LocalizedError("measurementTiles.invalidSource");
  const source = input as Record<string, unknown>;
  if (source.type === "device" && typeof source.deviceId === "string" && source.deviceId.length <= 128 && typeof source.capabilityId === "string" && source.capabilityId.length <= 128) return { type: "device", deviceId: source.deviceId, capabilityId: source.capabilityId };
  if (source.type === "logic" && typeof source.variableId === "string" && source.variableId.length <= 128) return { type: "logic", variableId: source.variableId };
  throw new LocalizedError("measurementTiles.invalidSource");
}

function normalize(input: unknown): MeasurementTileSettings {
  if (!input || typeof input !== "object") throw new LocalizedError("measurementTiles.invalidSettings");
  const settings = input as Record<string, unknown>;
  if (settings.count !== 2 && settings.count !== 4 && settings.count !== 6) throw new LocalizedError("measurementTiles.invalidCount");
  if (!Array.isArray(settings.tiles) || settings.tiles.length !== defaults.length) throw new LocalizedError("measurementTiles.wrongTileCount");
  const tiles = settings.tiles.map((entry, index) => {
    if (!entry || typeof entry !== "object") throw new LocalizedError("measurementTiles.invalidTile");
    const item = entry as Record<string, unknown>;
    if (item.id !== defaults[index].id) throw new LocalizedError("measurementTiles.fixedIdsOrOrder");
    if (typeof item.name !== "string" || !item.name.trim() || item.name.trim().length > 32) throw new LocalizedError("measurementTiles.nameLength");
    return { id: defaults[index].id, name: item.name.trim(), source: normalizeSource(item.source) };
  });
  return { count: settings.count, tiles };
}

export async function readMeasurementTiles(): Promise<MeasurementTileSettings> {
  try {
    const parsed = JSON.parse(await readFile(file, "utf8")) as unknown;
    return normalize(parsed);
  } catch {
    return { count: 4, tiles: defaults.map(tile => ({ ...tile })) };
  }
}

export async function saveMeasurementTiles(input: unknown): Promise<MeasurementTileSettings> {
  const settings = normalize(input);
  await mkdir(dirname(file), { recursive: true });
  await writeFileAtomic(file, JSON.stringify(settings, null, 2) + "\n");
  return settings;
}

export const defaultMeasurementTiles = defaults;
