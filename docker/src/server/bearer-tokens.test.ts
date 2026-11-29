import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TOKEN = "hdy_test-token-for-migration";
const digest = (value: string) => createHash("sha256").update(value).digest("hex");

let dataDir: string;
let previousDataDir: string | undefined;

beforeEach(async () => {
  dataDir = await mkdtemp(join(tmpdir(), "bearer-tokens-"));
  previousDataDir = process.env.DATA_DIR;
  process.env.DATA_DIR = dataDir;
  vi.resetModules();
});

afterEach(async () => {
  if (previousDataDir === undefined) delete process.env.DATA_DIR;
  else process.env.DATA_DIR = previousDataDir;
  await rm(dataDir, { recursive: true, force: true });
});

describe("bearer tokens", () => {
  it("copies the legacy weather token file once and keeps the existing token valid", async () => {
    await mkdir(join(dataDir, "weather"), { recursive: true });
    const legacy = [{ id: "legacy-id", name: "Homey", hash: digest(TOKEN), createdAt: "2026-11-12T18:25:01.000Z", lastFour: "test" }];
    await writeFile(join(dataDir, "weather", "tokens.json"), JSON.stringify(legacy));

    const tokens = await import("./bearer-tokens.js");
    expect(await tokens.isValidBearerToken(TOKEN)).toBe(true);
    expect(await tokens.listBearerTokens()).toEqual([{ id: "legacy-id", name: "Homey", createdAt: "2026-11-12T18:25:01.000Z", lastFour: "test" }]);

    // The new file exists now, so the legacy file is no longer read and the back-up stays untouched.
    const migrated = JSON.parse(await readFile(join(dataDir, "bearer-tokens", "tokens.json"), "utf8"));
    expect(migrated).toEqual(legacy);
    expect(JSON.parse(await readFile(join(dataDir, "weather", "tokens.json"), "utf8"))).toEqual(legacy);
  });

  it("creates, validates and revokes a bearer token in the new location", async () => {
    const tokens = await import("./bearer-tokens.js");
    const created = await tokens.createBearerToken("Homey Flow");
    expect(created.token.startsWith("hdy_")).toBe(true);
    expect(await tokens.isValidBearerToken(created.token)).toBe(true);
    expect(await tokens.isValidBearerToken("hdy_wrong")).toBe(false);

    expect(await tokens.revokeBearerToken(created.info.id)).toBe(true);
    expect(await tokens.isValidBearerToken(created.token)).toBe(false);
    expect(await tokens.revokeBearerToken(created.info.id)).toBe(false);
  });
});
