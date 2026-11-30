import { mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { writeFileAtomic } from "./atomic-file.js";

let directory: string;

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "atomic-file-"));
});

afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

describe("writeFileAtomic", () => {
  it("writes text and replaces an existing file without leaving temporary files", async () => {
    const file = join(directory, "settings.json");
    await writeFile(file, "old");
    await writeFileAtomic(file, "new\n");
    expect(await readFile(file, "utf8")).toBe("new\n");
    expect(await readdir(directory)).toEqual(["settings.json"]);
  });

  it("writes bytes unchanged, which the settings session key depends on", async () => {
    const file = join(directory, "settings-session.key");
    const bytes = Buffer.from([0, 1, 2, 250, 255]);
    await writeFileAtomic(file, bytes);
    expect((await readFile(file)).equals(bytes)).toBe(true);
  });

  // Windows ignores Unix permission bits, so this check only runs on Linux and macOS.
  it.skipIf(process.platform === "win32")("creates files readable only by the owner by default", async () => {
    const file = join(directory, "homey-connection.json");
    await writeFileAtomic(file, "{}\n");
    expect((await stat(file)).mode & 0o777).toBe(0o600);
  });

  it("removes its temporary file when the target directory does not exist", async () => {
    const file = join(directory, "missing", "settings.json");
    await expect(writeFileAtomic(file, "x")).rejects.toThrow();
    expect(await readdir(directory)).toEqual([]);
  });
});
