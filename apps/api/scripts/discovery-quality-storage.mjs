import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { lstat, mkdir, open, realpath } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { z } from "zod";

const rootDirectory = fileURLToPath(new URL("../../../", import.meta.url));
const directoryName = ".m6-evaluation-records";
const runIdentifier = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u;
const messages = {
  unsafe_path:
    "Use the non-redirected evaluation directory in the approved local checkout.",
  unsafe_permissions:
    "Have the operator correct the evaluation directory or file permissions before continuing.",
  verification_unavailable:
    "Local permission verification failed. Check filesystem access and availability before continuing.",
  invalid_run_id: "The diagnostic run ID is invalid for record retention.",
  record_exists:
    "A file already exists for this diagnostic run. Preserve it and reconcile the record.",
  record_write_failed:
    "The local record could not be written. Review the restricted directory before continuing.",
};

class StorageFailure extends Error {
  constructor(code) {
    super(messages[code]);
    this.code = code;
  }
}

export function qualityStorageFailure(error, fallback) {
  const code = error instanceof StorageFailure ? error.code : fallback;
  return { code, message: messages[code] };
}

// Invoke only this trusted script. Paths travel as data in the child's
// environment. The child returns bounded policy facts, never SIDs or ACL text.
const windowsScript = String.raw`
$ErrorActionPreference = 'Stop'
function Finish($value) {
    [Console]::WriteLine((ConvertTo-Json -InputObject $value -Compress -Depth 5))
    exit 0
}
function AssertLocalPath($name) {
    for ($current = $name; $current; $current = [IO.Path]::GetDirectoryName($current)) {
        if ([IO.File]::GetAttributes($current) -band [IO.FileAttributes]::ReparsePoint) {
            Finish @{ status = 'unsafe_path' }
        }
    }
}
try {
    $target = $env:HANDOVR_QUALITY_STORAGE_PATH
    $operation = $env:HANDOVR_QUALITY_STORAGE_OPERATION
    if ($operation -notin @('prepare', 'directory', 'record')) {
        Finish @{ status = 'verification_unavailable' }
    }
    $drive = [IO.DriveInfo]::new([IO.Path]::GetPathRoot($target))
    if ($drive.DriveType -ne [IO.DriveType]::Fixed) { Finish @{ status = 'unsafe_path' } }
    AssertLocalPath ([IO.Path]::GetDirectoryName($target))
    $operator = [Security.Principal.WindowsIdentity]::GetCurrent().User
    $system = [Security.Principal.SecurityIdentifier]::new('S-1-5-18')
    $administrators = [Security.Principal.SecurityIdentifier]::new('S-1-5-32-544')
    $full = [int][Security.AccessControl.FileSystemRights]::FullControl

    if ($operation -eq 'prepare' -and -not [IO.Directory]::Exists($target)) {
        $security = [Security.AccessControl.DirectorySecurity]::new()
        $security.SetOwner($operator)
        $security.SetAccessRuleProtection($true, $false)
        $inheritance = [Security.AccessControl.InheritanceFlags]'ContainerInherit, ObjectInherit'
        foreach ($sid in @($operator, $system, $administrators)) {
            $security.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new(
                $sid, 'FullControl', $inheritance, 'None', 'Allow'
            ))
        }
        [void][IO.Directory]::CreateDirectory($target, $security)
    }

    AssertLocalPath $target
    $directory = [bool]([IO.File]::GetAttributes($target) -band [IO.FileAttributes]::Directory)
    if ($directory -eq ($operation -eq 'record')) { Finish @{ status = 'unsafe_path' } }
    $sections = [Security.AccessControl.AccessControlSections]'Access, Owner'
    $access = if ($directory) { [IO.Directory]::GetAccessControl($target, $sections) }
              else { [IO.File]::GetAccessControl($target, $sections) }
    $descriptor = [Security.AccessControl.RawSecurityDescriptor]::new($access.GetSecurityDescriptorBinaryForm(), 0)
    $dacl = $descriptor.DiscretionaryAcl
    if ($null -eq $dacl -or $dacl.Count -gt 64) { Finish @{ status = 'unsafe_permissions' } }
    $entries = @(
        foreach ($ace in $dacl) {
            if ($ace -isnot [Security.AccessControl.CommonAce] -or
                $ace.AceType -ne [Security.AccessControl.AceType]::AccessAllowed) {
                Finish @{ status = 'unsafe_permissions' }
            }
            $sid = $ace.SecurityIdentifier.Value
            @{
                principal = if ($sid -eq $operator.Value) { 'operator' }
                            elseif ($sid -eq $system.Value) { 'system' }
                            elseif ($sid -eq $administrators.Value) { 'administrators' }
                            else { 'other' }
                flags = [int]$ace.AceFlags
                fullControl = ($ace.AccessMask -band $full) -eq $full
            }
        }
    )
    Finish @{
        status = 'inspected'
        ownerMatches = $descriptor.Owner.Value -eq $operator.Value
        protected = $access.AreAccessRulesProtected
        entries = $entries
    }
} catch {
    Finish @{ status = 'verification_unavailable' }
}
`;

const windowsEvidence = z.discriminatedUnion("status", [
  z
    .object({
      status: z.literal("inspected"),
      ownerMatches: z.boolean(),
      protected: z.boolean(),
      entries: z
        .array(
          z
            .object({
              principal: z.enum([
                "operator",
                "system",
                "administrators",
                "other",
              ]),
              flags: z.number().int().min(0).max(31),
              fullControl: z.boolean(),
            })
            .strict(),
        )
        .max(64),
    })
    .strict(),
  ...["unsafe_path", "unsafe_permissions", "verification_unavailable"].map(
    (status) => z.object({ status: z.literal(status) }).strict(),
  ),
]);
const exec = promisify(execFile);

async function inspectWindows({ path, operation, signal }) {
  const systemRoot = process.env.SystemRoot ?? "C:\\Windows";
  const binary = join(
    systemRoot,
    "System32",
    "WindowsPowerShell",
    "v1.0",
    "powershell.exe",
  );
  const { stdout } = await exec(
    binary,
    [
      "-NoProfile",
      "-NonInteractive",
      "-EncodedCommand",
      Buffer.from(windowsScript, "utf16le").toString("base64"),
    ],
    {
      env: {
        SystemRoot: systemRoot,
        HANDOVR_QUALITY_STORAGE_PATH: path,
        HANDOVR_QUALITY_STORAGE_OPERATION: operation,
      },
      windowsHide: true,
      timeout: 4000,
      maxBuffer: 16_384,
      signal,
    },
  );
  return JSON.parse(stdout);
}

const aceFlags = {
  objectInherit: 1,
  containerInherit: 2,
  noPropagate: 4,
  inheritOnly: 8,
  inherited: 16,
};

async function verifyWindows(inspect, path, operation, signal) {
  let evidence;
  try {
    evidence = windowsEvidence.parse(
      await inspect({ path, operation, signal }),
    );
  } catch {
    throw new StorageFailure("verification_unavailable");
  }
  if (evidence.status !== "inspected")
    throw new StorageFailure(evidence.status);
  const directory = operation !== "record";
  const controlled = evidence.entries.every(
    ({ principal, flags }) =>
      principal !== "other" &&
      (!directory || (flags & aceFlags.inherited) === 0),
  );
  const inheritance = aceFlags.objectInherit | aceFlags.containerInherit;
  const operatorControl = evidence.entries.some(
    ({ principal, flags, fullControl }) =>
      principal === "operator" &&
      fullControl &&
      (flags & aceFlags.inheritOnly) === 0 &&
      (!directory ||
        ((flags & inheritance) === inheritance &&
          (flags & aceFlags.noPropagate) === 0)),
  );
  if (
    !evidence.ownerMatches ||
    (directory && !evidence.protected) ||
    !controlled ||
    !operatorControl
  )
    throw new StorageFailure("unsafe_permissions");
}

async function pathInfo(path, directory) {
  const info = await lstat(path);
  if (
    !(directory ? info.isDirectory() : info.isFile()) ||
    relative(path, await realpath(path)) !== ""
  )
    throw new StorageFailure("unsafe_path");
  return info;
}

function verifyUnix(info, mode) {
  if (typeof process.geteuid !== "function")
    throw new StorageFailure("verification_unavailable");
  if ((info.mode & 0o7777) !== mode || info.uid !== process.geteuid())
    throw new StorageFailure("unsafe_permissions");
}

export function qualityRecordStorage({
  root = rootDirectory,
  windows = process.platform === "win32" ? inspectWindows : undefined,
  openHandle = open,
} = {}) {
  const approvedRoot = resolve(root);
  const destination = join(approvedRoot, directoryName);
  const supportsDirectorySync = process.platform === "linux" && !windows;

  async function verifyDirectory(operation, signal) {
    const parent = await pathInfo(approvedRoot, true);
    const existing = await pathInfo(destination, true).catch((error) => {
      if (windows && operation === "prepare" && error?.code === "ENOENT")
        return undefined;
      throw error;
    });
    if (windows) await verifyWindows(windows, destination, operation, signal);
    const directory = windows ? await pathInfo(destination, true) : existing;
    if (
      directory.dev !== parent.dev ||
      (existing && directory.ino !== existing.ino)
    )
      throw new StorageFailure("unsafe_path");
    if (!windows) verifyUnix(directory, 0o700);
    signal?.throwIfAborted();
    return { parent, directory };
  }

  async function syncDirectory(path, expected, signal) {
    const flags =
      constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW;
    const handle = await openHandle(path, flags);
    try {
      const opened = await handle.stat();
      const verifyPath = async () => {
        const named = await pathInfo(path, true);
        if (
          !opened.isDirectory() ||
          [opened, named].some(
            ({ dev, ino }) => dev !== expected.dev || ino !== expected.ino,
          )
        )
          throw new StorageFailure("unsafe_path");
        if (path === destination) verifyUnix(named, 0o700);
        signal?.throwIfAborted();
      };
      await verifyPath();
      await handle.sync();
      await verifyPath();
    } finally {
      await handle.close();
    }
  }

  async function verifyFile(filename, handle, signal) {
    const [entry, opened] = await Promise.all([
      pathInfo(filename, false),
      handle.stat(),
    ]);
    if (
      entry.ino !== opened.ino ||
      entry.dev !== opened.dev ||
      opened.nlink !== 1
    )
      throw new StorageFailure("unsafe_path");
    if (windows) await verifyWindows(windows, filename, "record", signal);
    else verifyUnix(opened, 0o600);
    signal?.throwIfAborted();
    return opened;
  }

  async function readRecord(runId, signal) {
    if (!runIdentifier.test(runId)) throw new StorageFailure("invalid_run_id");
    const filename = join(destination, runId + ".json");
    await verifyDirectory("directory", signal);
    await pathInfo(filename, false);
    const handle = await openHandle(filename, "r");
    try {
      const { size } = await verifyFile(filename, handle, signal);
      const bytes = Buffer.alloc(8193);
      if (size >= bytes.length)
        throw new StorageFailure("verification_unavailable");
      const { bytesRead } = await handle.read(bytes, 0, bytes.length, 0);
      await verifyFile(filename, handle, signal);
      if (bytesRead !== size)
        throw new StorageFailure("verification_unavailable");
      return JSON.parse(bytes.toString("utf8", 0, bytesRead));
    } finally {
      await handle.close();
    }
  }

  async function readVerifiedCostExport(archiveRef, signal, read) {
    if (!runIdentifier.test(archiveRef))
      throw new StorageFailure("invalid_run_id");
    const filename = join(destination, archiveRef + ".cost-export");
    await verifyDirectory("directory", signal);
    await pathInfo(filename, false);
    const handle = await openHandle(filename, "r");
    try {
      const before = await verifyFile(filename, handle, signal);
      if (before.size === 0)
        throw new StorageFailure("verification_unavailable");
      const { bytesRead, value } = await read(handle, before.size);
      const after = await verifyFile(filename, handle, signal);
      if (
        bytesRead !== before.size ||
        after.size !== before.size ||
        after.mtimeMs !== before.mtimeMs ||
        after.ctimeMs !== before.ctimeMs
      )
        throw new StorageFailure("verification_unavailable");
      return value;
    } finally {
      await handle.close();
    }
  }

  return {
    async prepare(signal) {
      try {
        await pathInfo(approvedRoot, true);
        if (!windows) {
          await mkdir(destination, { mode: 0o700 }).catch((error) => {
            if (error?.code !== "EEXIST") throw error;
          });
        }
        await verifyDirectory("prepare", signal);
        return destination;
      } catch (error) {
        if (error instanceof StorageFailure) throw error;
        throw new StorageFailure("verification_unavailable");
      }
    },
    readApproval: readRecord,
    readReconciliation: readRecord,
    async hashCostExport(archiveRef, signal) {
      return readVerifiedCostExport(
        archiveRef,
        signal,
        async (handle, size) => {
          const hash = createHash("sha256");
          let bytesRead = 0;
          for await (const chunk of handle.createReadStream({
            start: 0,
            end: size - 1,
            autoClose: false,
            signal,
          })) {
            hash.update(chunk);
            bytesRead += chunk.length;
          }
          return { bytesRead, value: hash.digest("hex") };
        },
      );
    },
    async readCostExport(archiveRef, signal) {
      return readVerifiedCostExport(
        archiveRef,
        signal,
        async (handle, size) => {
          if (size > 512 * 1024)
            throw new StorageFailure("verification_unavailable");
          const value = Buffer.alloc(size);
          const { bytesRead } = await handle.read(value, 0, size, 0);
          return { bytesRead, value };
        },
      );
    },
    async write(record, signal, { durable = false } = {}) {
      if (typeof record.runId !== "string" || !runIdentifier.test(record.runId))
        throw new StorageFailure("invalid_run_id");
      const filename = join(destination, record.runId + ".json");
      try {
        const { parent, directory } = await verifyDirectory(
          "directory",
          signal,
        );
        const handle = await openHandle(filename, "wx", 0o600);
        try {
          await verifyFile(filename, handle, signal);
          await handle.writeFile(JSON.stringify(record, null, 2) + "\n");
          if (durable) {
            await handle.sync();
            // Windows keeps file sync and exclusive creation. Namespace
            // persistence through the Windows Node API is unverified.
            if (supportsDirectorySync) {
              await syncDirectory(destination, directory, signal);
              // Persist the storage directory itself if prepare just made it.
              await syncDirectory(approvedRoot, parent, signal);
            }
          }
          await verifyFile(filename, handle, signal);
        } finally {
          await handle.close();
        }
      } catch (error) {
        if (error instanceof StorageFailure) throw error;
        throw new StorageFailure(
          error?.code === "EEXIST" ? "record_exists" : "record_write_failed",
        );
      }
    },
  };
}
