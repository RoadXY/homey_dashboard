import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { access, mkdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { LocalizedError } from "./messages.js";
import { writeFileAtomic } from "./atomic-file.js";

/**
 * Bearer tokens for the external dashboard API (Homey Flows, scripts). They are stored as
 * SHA-256 hashes only. A token authorizes every /api/v1 route; see src/server/index.ts.
 */
type StoredToken = {
  id: string;
  name: string;
  hash: string;
  createdAt: string;
  lastFour: string;
};
export type BearerTokenInfo = Omit<StoredToken, "hash">;
const dataDirectory = process.env.DATA_DIR ?? join(process.cwd(), "data");
const tokenFile = join(dataDirectory, "bearer-tokens", "tokens.json");
/** Tokens were stored here before the rename. They are copied once, the old file is kept as a back-up. */
const legacyTokenFile = join(dataDirectory, "weather", "tokens.json");
let writeQueue: Promise<void> = Promise.resolve();

async function migrateLegacyTokenFile(): Promise<void> {
  try {
    await access(tokenFile);
    return;
  } catch {
    // The new file does not exist yet.
  }
  try {
    await mkdir(dirname(tokenFile), { recursive: true });
    await writeFileAtomic(tokenFile, await readFile(legacyTokenFile, "utf8"));
  } catch {
    // No legacy file: nothing to migrate.
  }
}

async function readTokens(): Promise<StoredToken[]> {
  await migrateLegacyTokenFile();
  try {
    const value = JSON.parse(await readFile(tokenFile, "utf8")) as unknown;
    if (!Array.isArray(value)) return [];
    return value.filter((item): item is StoredToken =>
      !!item && typeof item.id === "string" && typeof item.name === "string" &&
      typeof item.hash === "string" && typeof item.createdAt === "string" && typeof item.lastFour === "string"
    );
  } catch { return []; }
}
async function saveTokens(tokens: StoredToken[]): Promise<void> {
  const operation = writeQueue.then(async () => {
    await mkdir(dirname(tokenFile), { recursive: true });
    await writeFileAtomic(tokenFile, JSON.stringify(tokens, null, 2) + "\n");
  });
  writeQueue = operation.catch(() => undefined);
  await operation;
}
function digest(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}
export async function listBearerTokens(): Promise<BearerTokenInfo[]> {
  return (await readTokens()).map(({ hash: _hash, ...info }) => info);
}
export async function createBearerToken(name: string): Promise<{ token: string; info: BearerTokenInfo }> {
  const cleanName = name.trim();
  if (!cleanName || cleanName.length > 60) throw new LocalizedError("bearerToken.nameLength");
  const token = "hdy_" + randomBytes(32).toString("base64url");
  const record: StoredToken = {
    id: randomUUID(), name: cleanName, hash: digest(token),
    createdAt: new Date().toISOString(), lastFour: token.slice(-4),
  };
  const tokens = await readTokens();
  tokens.push(record);
  await saveTokens(tokens);
  const { hash: _hash, ...info } = record;
  return { token, info };
}
export async function revokeBearerToken(id: string): Promise<boolean> {
  const tokens = await readTokens();
  const next = tokens.filter((token) => token.id !== id);
  if (next.length === tokens.length) return false;
  await saveTokens(next);
  return true;
}
export async function isValidBearerToken(candidate: string): Promise<boolean> {
  if (!candidate || candidate.length > 256) return false;
  const candidateHash = Buffer.from(digest(candidate), "hex");
  const tokens = await readTokens();
  return tokens.some((token) => {
    const storedHash = Buffer.from(token.hash, "hex");
    return storedHash.length === candidateHash.length && timingSafeEqual(storedHash, candidateHash);
  });
}
