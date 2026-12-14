import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { constants, existsSync } from "node:fs";
import {
  chmod,
  copyFile,
  lstat,
  mkdir,
  mkdtemp,
  open,
  readFile,
  readdir,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import process from "node:process";
import { fileURLToPath, URL } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { qualityRecordStorage } from "../scripts/discovery-quality-storage.mjs";

const name = ".m6-evaluation-records";
const runId = "0cd993e7-c0ac-4b20-a6f6-0e7421ccf093";
const record = { runId, fixture: "synthetic-only" };
const protectedEvidence = {
  status: "inspected",
  ownerMatches: true,
  protected: true,
  entries: [
    { principal: "operator", flags: 3, fullControl: true },
    { principal: "system", flags: 3, fullControl: true },
    { principal: "administrators", flags: 3, fullControl: true },
  ],
};

let root;
let temp;
beforeEach(async () => {
  temp = await realpath(tmpdir());
  root = await mkdtemp(join(temp, "handovr-r01 ACL ' "));
});
afterEach(async () => {
  const actual = await realpath(root);
  assert.equal(relative(temp, dirname(actual)), "");
  assert.equal(relative(root, actual), "");
  await rm(root, { recursive: true, force: true });
});

describe("R01 Windows ACL evidence with synthetic inspection", () => {
  it.each([
    ["unprotected inheritance", { protected: false }],
    ["different owner", { ownerMatches: false }],
    [
      "broad principal",
      {
        entries: [
          ...protectedEvidence.entries,
          { principal: "other", flags: 0, fullControl: false },
        ],
      },
    ],
    [
      "unexpected inherited ACE",
      {
        entries: [
          ...protectedEvidence.entries,
          { principal: "system", flags: 16, fullControl: true },
        ],
      },
    ],
    [
      "missing operator control",
      { entries: [{ principal: "operator", flags: 3, fullControl: false }] },
    ],
    [
      "inherit-only operator control",
      { entries: [{ principal: "operator", flags: 11, fullControl: true }] },
    ],
    [
      "operator access does not propagate",
      { entries: [{ principal: "operator", flags: 7, fullControl: true }] },
    ],
  ])("rejects %s", async (_case, evidence) => {
    const directory = join(root, name);
    await mkdir(directory);
    const windows = vi
      .fn()
      .mockResolvedValue({ ...protectedEvidence, ...evidence });
    await expect(
      qualityRecordStorage({ root, windows }).prepare(),
    ).rejects.toMatchObject({ code: "unsafe_permissions" });
    expect(windows).toHaveBeenCalledWith({
      path: directory,
      operation: "prepare",
      signal: undefined,
    });
    expect(await readdir(directory)).toEqual([]);
  });

  it("admits full operator access with only the delegated platform principals", async () => {
    const path = join(root, name);
    await mkdir(path);
    const windows = vi.fn().mockResolvedValue(protectedEvidence);
    await expect(
      qualityRecordStorage({ root, windows }).prepare(),
    ).resolves.toBe(path);
  });

  it.each([
    { status: "verification_unavailable" },
    { status: "unknown-platform-attribute" },
    { ...protectedEvidence, protected: "true" },
    { ...protectedEvidence, rawAcl: "private-acl-marker" },
    {
      ...protectedEvidence,
      entries: [{ principal: "operator", flags: 128, fullControl: true }],
    },
  ])(
    "fails closed with unsupported or unavailable evidence",
    async (evidence) => {
      await mkdir(join(root, name));
      const windows = vi.fn().mockResolvedValue(evidence);
      await expect(
        qualityRecordStorage({ root, windows }).prepare(),
      ).rejects.toMatchObject({
        code: "verification_unavailable",
      });
    },
  );

  it("redacts ACL inspection exceptions", async () => {
    const windows = vi.fn().mockRejectedValue(new Error("private-acl-marker"));
    const failure = qualityRecordStorage({ root, windows }).prepare();
    await expect(failure).rejects.toMatchObject({
      code: "verification_unavailable",
    });
    await expect(failure).rejects.not.toThrow("private-acl-marker");
  });

  it("honors native rejection of a reparse point even if its lexical path matches", async () => {
    await mkdir(join(root, name));
    const windows = vi.fn().mockResolvedValue({ status: "unsafe_path" });
    await expect(
      qualityRecordStorage({ root, windows }).prepare(),
    ).rejects.toMatchObject({ code: "unsafe_path" });
  });

  it("does not write record content through an unverified resulting file ACL", async () => {
    const directory = join(root, name);
    await mkdir(directory);
    const windows = vi.fn(async ({ operation }) =>
      operation === "record"
        ? {
            status: "unsafe_permissions",
          }
        : protectedEvidence,
    );
    const storage = qualityRecordStorage({ root, windows });
    await storage.prepare();
    await expect(storage.write(record)).rejects.toMatchObject({
      code: "unsafe_permissions",
    });
    expect(await readFile(join(directory, runId + ".json"), "utf8")).toBe("");
  });
});

describe("protected Cost export archives", () => {
  it("hashes the original bytes and rejects unavailable protected evidence", async () => {
    const directory = join(root, name);
    await mkdir(directory, { mode: 0o700 });
    const windows = vi.fn(async () => protectedEvidence);
    const storage = qualityRecordStorage({ root, windows });
    await storage.prepare();

    const bytes = Buffer.from(
      "day,line,usd\r\n2026-12-11,synthetic,0.004476235\r\n",
    );
    const archive = join(directory, runId + ".cost-export");
    await expect(storage.hashCostExport(runId)).rejects.toThrow();
    await expect(storage.readCostExport(runId)).rejects.toThrow();
    await writeFile(archive, bytes, { mode: 0o600, flag: "wx" });
    await expect(storage.hashCostExport(runId)).resolves.toBe(
      createHash("sha256").update(bytes).digest("hex"),
    );
    await expect(storage.readCostExport(runId)).resolves.toEqual(bytes);
    expect(windows).toHaveBeenCalledWith({
      path: archive,
      operation: "record",
      signal: undefined,
    });
    windows
      .mockResolvedValueOnce(protectedEvidence)
      .mockResolvedValueOnce({ status: "unsafe_permissions" });
    await expect(storage.hashCostExport(runId)).rejects.toMatchObject({
      code: "unsafe_permissions",
    });
  });
});

describe(`R01 native storage policy on ${process.platform}`, () => {
  function grantEveryoneRead(directory) {
    const binary = join(
      process.env.SystemRoot ?? "C:\\Windows",
      "System32",
      "icacls.exe",
    );
    execFileSync(binary, [directory, "/grant", "*S-1-1-0:(OI)(CI)(RX)"], {
      stdio: "ignore",
      timeout: 4000,
    });
  }

  it("creates and verifies a new destination, reuses it and creates one protected file exclusively", async () => {
    const storage = qualityRecordStorage({ root });
    const directory = await storage.prepare();
    expect(await storage.prepare()).toBe(directory);
    await storage.write(record);
    const filename = join(directory, runId + ".json");
    const original = await readFile(filename, "utf8");
    expect(JSON.parse(original)).toEqual(record);
    await expect(
      storage.write({ ...record, fixture: "replacement" }),
    ).rejects.toMatchObject({ code: "record_exists" });
    expect(await readFile(filename, "utf8")).toBe(original);
    if (process.platform !== "win32") {
      expect((await lstat(directory)).mode & 0o7777).toBe(0o700);
      expect((await lstat(filename)).mode & 0o7777).toBe(0o600);
    }
  }, 20_000);

  it("refuses an inadequately protected existing destination without changing it", async () => {
    const directory = join(root, name);
    if (process.platform === "win32") grantEveryoneRead(root);
    await mkdir(directory, { mode: 0o700 });
    if (process.platform !== "win32") await chmod(directory, 0o750);
    const storage = qualityRecordStorage({ root });
    await expect(storage.prepare()).rejects.toMatchObject({
      code: "unsafe_permissions",
    });
    await expect(storage.prepare()).rejects.toMatchObject({
      code: "unsafe_permissions",
    });
    expect(await readdir(directory)).toEqual([]);
  }, 15_000);

  it("rechecks permissions before opening a file after successful preflight", async () => {
    const storage = qualityRecordStorage({ root });
    const directory = await storage.prepare();
    if (process.platform === "win32") grantEveryoneRead(directory);
    else await chmod(directory, 0o755);
    await expect(storage.write(record)).rejects.toMatchObject({
      code: "unsafe_permissions",
    });
    expect(await readdir(directory)).toEqual([]);
  }, 15_000);

  it("rejects a linked destination without reaching the target", async () => {
    const target = join(root, "real");
    await mkdir(target);
    await symlink(
      target,
      join(root, name),
      process.platform === "win32" ? "junction" : "dir",
    );
    await expect(
      qualityRecordStorage({ root }).prepare(),
    ).rejects.toMatchObject({ code: "unsafe_path" });
    expect(await readdir(target)).toEqual([]);
  });

  it("rejects a noncanonical approved root", async () => {
    const actual = join(root, "actual");
    const alias = join(root, "alias");
    await mkdir(actual);
    await symlink(
      actual,
      alias,
      process.platform === "win32" ? "junction" : "dir",
    );
    await expect(
      qualityRecordStorage({ root: alias }).prepare(),
    ).rejects.toMatchObject({ code: "unsafe_path" });
    expect(await readdir(actual)).toEqual([]);
  });

  it("rejects a non-directory entry without changing its bytes", async () => {
    const file = join(root, name);
    await writeFile(file, "synthetic");
    await expect(
      qualityRecordStorage({ root }).prepare(),
    ).rejects.toMatchObject({ code: "unsafe_path" });
    expect(await readFile(file, "utf8")).toBe("synthetic");
  });

  it("rejects invalid run identifiers before touching the destination", async () => {
    const storage = qualityRecordStorage({ root });
    await expect(
      storage.write({ runId: "../not-a-run" }),
    ).rejects.toMatchObject({ code: "invalid_run_id" });
    expect(await readdir(root)).toEqual([]);
  });

  it("keeps the fixed destination excluded by the root Git ignore policy", async () => {
    const source = fileURLToPath(new URL("../../../", import.meta.url));
    const checkout = existsSync(join(source, ".git"));
    const cwd = checkout ? source : root;
    if (!checkout) {
      execFileSync("git", ["init", "--quiet", "--template="], { cwd });
      await copyFile(join(source, ".gitignore"), join(cwd, ".gitignore"));
    }
    const path = name + "/" + runId + ".json";
    const output = execFileSync("git", ["check-ignore", "-v", "--", path], {
      cwd,
      encoding: "utf8",
    });
    const [rule, ignored] = output.trimEnd().split("\t");
    expect(rule).toMatch(/^\.gitignore:/u);
    expect(ignored).toBe(path);
  });
});

describe("R02 durable restricted writes", () => {
  function trackingOpen(synced, fail) {
    return async (path, flags, mode) => {
      const handle = await open(path, flags, mode);
      const phase =
        flags === "wx" ? "file" : path === root ? "approved root" : "directory";
      if (phase !== "file")
        expect(flags).toBe(
          constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW,
        );
      return {
        stat: () => handle.stat(),
        writeFile: async (...args) => {
          if (fail === "write") throw new Error("synthetic disk write failure");
          return handle.writeFile(...args);
        },
        sync: async () => {
          synced.push(phase);
          if (fail === phase) throw new Error("synthetic disk sync failure");
          return handle.sync();
        },
        close: () => handle.close(),
      };
    };
  }

  it.skipIf(process.platform !== "linux")(
    "flushes the file, record directory and approved root in order",
    async () => {
      const synced = [];
      const store = qualityRecordStorage({
        root,
        openHandle: trackingOpen(synced),
      });
      await store.prepare();
      await store.write(record, undefined, { durable: true });
      expect(synced).toEqual(["file", "directory", "approved root"]);
      expect(
        JSON.parse(await readFile(join(root, name, runId + ".json"), "utf8")),
      ).toEqual(record);
    },
  );

  it("flushes the file and preserves exclusivity under the Windows ACL policy", async () => {
    const synced = [];
    await mkdir(join(root, name), { mode: 0o700 });
    const store = qualityRecordStorage({
      root,
      windows: async () => protectedEvidence,
      openHandle: trackingOpen(synced),
    });
    await store.prepare();
    await store.write(record, undefined, { durable: true });
    expect(synced).toEqual(["file"]);
    await expect(
      store.write(record, undefined, { durable: true }),
    ).rejects.toMatchObject({ code: "record_exists" });
    expect(
      JSON.parse(await readFile(join(root, name, runId + ".json"), "utf8")),
    ).toEqual(record);
  });

  it.each(["write", "file"])(
    "fails closed and retains the claimed path on %s failure",
    async (phase) => {
      const synced = [];
      await mkdir(join(root, name), { mode: 0o700 });
      const store = qualityRecordStorage({
        root,
        windows: async () => protectedEvidence,
        openHandle: trackingOpen(synced, phase),
      });
      await expect(
        store.write(record, undefined, { durable: true }),
      ).rejects.toMatchObject({ code: "record_write_failed" });
      expect(synced).toEqual(phase === "file" ? ["file"] : []);
      await expect(
        store.write(record, undefined, { durable: true }),
      ).rejects.toMatchObject({ code: "record_exists" });
    },
  );

  it.skipIf(process.platform !== "linux").each(["directory", "approved root"])(
    "fails closed and retains the claimed path if syncing the %s fails",
    async (phase) => {
      const synced = [];
      const store = qualityRecordStorage({
        root,
        openHandle: trackingOpen(synced, phase),
      });
      await store.prepare();
      await expect(
        store.write(record, undefined, { durable: true }),
      ).rejects.toMatchObject({ code: "record_write_failed" });
      expect(synced).toEqual(
        phase === "directory"
          ? ["file", "directory"]
          : ["file", "directory", "approved root"],
      );
      await expect(
        store.write(record, undefined, { durable: true }),
      ).rejects.toMatchObject({ code: "record_exists" });
    },
  );
});
