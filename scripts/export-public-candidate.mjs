import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const repository = fileURLToPath(new URL("../", import.meta.url));
const policy = new URL("../docs/release/public-candidate/", import.meta.url);
const { source, files, documents, excludedCategories } = JSON.parse(
  readFileSync(new URL("scope.json", policy), "utf8"),
);
const [requested, date, ...extra] = process.argv.slice(2);
assert.ok(
  requested && /^\d{4}-\d{2}-\d{2}$/u.test(date) && !extra.length,
  "Usage: node scripts/export-public-candidate.mjs OUTPUT YYYY-MM-DD",
);
assert.match(source, /^[0-9a-f]{40}$/u);

function git(...args) {
  return execFileSync("git", args, { cwd: repository });
}

const destination = resolve(requested);
const canonical = resolve(
  realpathSync(dirname(destination)),
  relative(dirname(destination), destination),
);
const worktrees = git("worktree", "list", "--porcelain", "-z")
  .toString("utf8")
  .split("\0")
  .filter((line) => line.startsWith("worktree "));
for (const entry of worktrees) {
  const root = realpathSync(entry.slice(9));
  const path = relative(root, canonical);
  assert.ok(
    isAbsolute(path) || path === ".." || path.startsWith(".." + sep),
    "Candidate must be outside all engineering worktrees",
  );
}
assert.ok(!existsSync(canonical), "Candidate destination already exists");

const tree = new Map(
  git("ls-tree", "-rz", "--full-tree", source)
    .toString("utf8")
    .split("\0")
    .filter(Boolean)
    .map((entry) => {
      const end = entry.indexOf("\t");
      const [mode, kind, object] = entry.slice(0, end).split(" ");
      return [entry.slice(end + 1), { mode, kind, object }];
    }),
);

const paths = new Set();
function validatePath(path) {
  assert.match(
    path,
    /^(?!\.git(?:\/|$))(?!.*(?:^|\/)\.\.?(?:\/|$))[a-zA-Z0-9_.\/-]+$/u,
  );
  assert.ok(
    !isAbsolute(path) && !paths.has(path.toLowerCase()),
    "Unsafe or duplicate path",
  );
  paths.add(path.toLowerCase());
}
function sha256(contents) {
  return createHash("sha256").update(contents).digest("hex");
}

const included = new Map();
for (const path of files) {
  validatePath(path);
  const entry = tree.get(path);
  assert.ok(
    entry?.kind === "blob" && entry.mode === "100644",
    "Expected tracked regular file: " + path,
  );
  const contents = git("cat-file", "blob", entry.object);
  const blobId = createHash("sha1")
    .update("blob " + contents.length + "\0")
    .update(contents)
    .digest("hex");
  assert.equal(blobId, entry.object, "Git blob mismatch: " + path);
  included.set(path, { contents, sourceBlob: entry.object });
}

for (const path of Object.keys(documents)) {
  validatePath(path);
  const document = documents[path];
  assert.match(document, /^[\w-]+\.md$/u, "Expected public document template");
  included.set(path, { contents: readFileSync(new URL(document, policy)) });
}

const excluded = [...tree.keys()].filter((path) => !files.includes(path));
const categoryCounts = new Map(
  excludedCategories.map(({ category }) => [category, 0]),
);
for (const path of excluded) {
  const matches = excludedCategories.filter(({ pattern }) =>
    new RegExp(pattern, "u").test(path),
  );
  assert.equal(
    matches.length,
    1,
    "Unclassified or ambiguous exclusion: " + path,
  );
  const { category } = matches[0];
  categoryCounts.set(category, categoryCounts.get(category) + 1);
}

const lockfile = included.get("pnpm-lock.yaml");
assert.ok(lockfile?.sourceBlob, "Frozen lockfile is required");
mkdirSync(canonical);
for (const [path, { contents }] of included) {
  const target = resolve(canonical, path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, contents, { flag: "wx" });
  assert.equal(
    sha256(readFileSync(target)),
    sha256(contents),
    "Written file mismatch: " + path,
  );
}

const manifest = {
  engineeringSourceSha: source,
  preparedOn: date,
  publicationApproval:
    "Pending owner scope, rights, license, and exact final release approval",
  engineeringTrackedFiles: tree.size,
  exactSourceFiles: files.length,
  excludedEngineeringFiles: excluded.length,
  applicationSourceEquivalence:
    "Included application source, tests and build inputs match the named Git tree byte-for-byte",
  dependencyLock: {
    gitBlob: lockfile.sourceBlob,
    sha256: sha256(lockfile.contents),
  },
  localScopeExclusions: [...categoryCounts].map(([category, count]) => ({
    category,
    count,
  })),
  documentationSubstitutionsAndAdditions: Object.keys(documents),
  files: [...included].map(([path, { contents, sourceBlob }]) => ({
    path,
    sha256: sha256(contents),
    ...(sourceBlob ? { sourceBlob } : {}),
  })),
};
writeFileSync(
  resolve(canonical, "release-provenance.json"),
  JSON.stringify(manifest, null, 2) + "\n",
  { flag: "wx" },
);
console.log(
  JSON.stringify({
    source,
    exactSourceFiles: files.length,
    excludedEngineeringFiles: excluded.length,
    candidateFiles: included.size + 1,
    lockfileSha256: manifest.dependencyLock.sha256,
    provenanceSha256: sha256(
      readFileSync(resolve(canonical, "release-provenance.json")),
    ),
  }),
);
