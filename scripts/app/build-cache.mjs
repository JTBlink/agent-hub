import { cargoTargetDir } from "../shared/cargo-target.mjs";
import { repositoryRoot } from "../shared/paths.mjs";
import {
  closeSync,
  existsSync,
  lstatSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  rmSync,
} from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { rcompare } from "semver";
import { cargoBuildActive } from "./build-cache-activity.mjs";

const ROOT = repositoryRoot;
const cargoHash = "[a-f0-9]{16}";
const packagePattern = new RegExp(`^agent-hub-(${cargoHash})$`);
const unitPattern = new RegExp(`^(${cargoHash})$`);
const targetPattern = /^(?:test-)?(?:lib|bin|integration-test|example)-(.+)$/;
const objectPattern = /^(?:app_lib|agent_hub(?:_cli)?)(?:[.-]).*\.rcgu\.o$/;

export { cargoTargetDir };

function entries(directory) {
  if (!existsSync(directory)) return [];
  // Never follow directory links while finding disposable build artifacts.
  if (lstatSync(directory).isSymbolicLink()) return [];
  return readdirSync(directory, { withFileTypes: true });
}

function updatedSince(path, before) {
  const stat = lstatSync(path);
  if (stat.mtimeMs > before) return true;
  return (
    stat.isDirectory() &&
    entries(path).some((entry) => updatedSince(join(path, entry.name), before))
  );
}

/** Read ar member names without loading the (potentially very large) library. */
function archiveMembers(path) {
  if (!existsSync(path)) return null;
  const fd = openSync(path, "r");
  const read = (length, position) => {
    const buffer = Buffer.alloc(length);
    if (readSync(fd, buffer, 0, length, position) !== length)
      throw new Error(`Invalid archive: ${basename(path)}`);
    return buffer.toString();
  };
  const names = new Set();
  try {
    if (read(8, 0) !== "!<arch>\n") throw new Error("Invalid ar header");
    const length = lstatSync(path).size;
    let strings = "";
    for (let offset = 8; offset < length;) {
      const header = read(60, offset);
      const size = Number(header.slice(48, 58).trim());
      if (
        header.slice(58) !== "`\n" ||
        !Number.isSafeInteger(size) ||
        size < 0 ||
        offset + 60 + size > length
      )
        throw new Error("Invalid ar member");
      let name = header.slice(0, 16).trim();
      if (name.startsWith("#1/")) {
        const nameSize = Number(name.slice(3));
        if (
          !Number.isSafeInteger(nameSize) ||
          nameSize > size ||
          nameSize > 4096
        )
          throw new Error("Invalid ar member name");
        name = read(nameSize, offset + 60).replace(/\0+$/, "");
      } else if (name === "//") {
        if (size > 1024 * 1024) throw new Error("Oversized ar string table");
        strings = read(size, offset + 60);
      } else if (/^\/\d+$/.test(name)) {
        name = strings.slice(Number(name.slice(1))).split("/\n")[0];
      } else name = name.replace(/\/$/, "");
      names.add(name);
      offset += 60 + size + (size % 2);
    }
    return names;
  } finally {
    closeSync(fd);
  }
}

function fingerprints(root, pattern, nested = false) {
  return entries(root).flatMap((entry) => {
    const match = entry.isDirectory() && entry.name.match(pattern);
    if (!match) return [];
    const directory = join(root, entry.name);
    const fingerprintDir = nested ? join(directory, "fingerprint") : directory;
    const fingerprintEntries = entries(fingerprintDir);
    const files = new Set(
      fingerprintEntries
        .filter((file) => file.isFile())
        .map((file) => file.name),
    );
    const descriptors = [...files].filter((name) => name.endsWith(".json"));
    const stamps = new Set(descriptors.map((name) => name.slice(0, -5)));
    if (nested && files.has("invoked.timestamp"))
      for (const name of files)
        if (name.startsWith("output-")) stamps.add(name.slice(7));
    // A nested unit can be retired as a whole only if it has one owner.
    if (nested && stamps.size !== 1) return [];
    return [...stamps].flatMap((stamp) => {
      const target = stamp.match(targetPattern)?.[1];
      if (!target) return [];
      const completed =
        files.has(stamp) && lstatSync(join(fingerprintDir, stamp));
      const name = `${stamp}.json`;
      const hasDescriptor = files.has(name);
      if (completed?.size && !hasDescriptor) return [];
      if (
        !completed?.size &&
        (!nested ||
          !files.has("invoked.timestamp") ||
          fingerprintEntries.length !== files.size)
      )
        return [];
      const profile = hasDescriptor
        ? JSON.parse(readFileSync(join(fingerprintDir, name), "utf8")).profile
        : undefined;
      if (hasDescriptor && !Number.isInteger(profile)) return [];
      return [
        {
          directory,
          hash: match[1],
          stamp,
          target: target.replaceAll("-", "_"),
          time: completed?.size ? completed.mtimeMs : undefined,
          key: hasDescriptor ? JSON.stringify([stamp, profile]) : undefined,
        },
      ];
    });
  });
}

function pruneProfile(profile, remove) {
  const deps = join(profile, "deps");
  const fingerprintsInProfile = fingerprints(
    join(profile, ".fingerprint"),
    packagePattern,
  );
  const build = join(profile, "build");
  // Newer Cargo layouts store outputs beside the nested unit fingerprint.
  if (
    entries(build).some(
      (entry) => entry.name === "agent-hub" && entry.isDirectory(),
    )
  )
    fingerprintsInProfile.push(
      ...fingerprints(join(build, "agent-hub"), unitPattern, true),
    );

  const records = fingerprintsInProfile.filter(
    ({ time }) => time !== undefined,
  );
  const latest = new Map();
  const latestByTarget = new Map();
  for (const { key, stamp, time } of records) {
    latest.set(key, Math.max(latest.get(key) ?? -Infinity, time));
    latestByTarget.set(
      stamp,
      Math.max(latestByTarget.get(stamp) ?? -Infinity, time),
    );
  }
  for (const { directory, key, stamp, time } of fingerprintsInProfile) {
    if (time !== undefined) continue;
    // Cargo can leave objects and a diagnostic log without ever writing a
    // success stamp. Require a later successful build before retiring them.
    const replacement = key ? latest.get(key) : latestByTarget.get(stamp);
    if (replacement !== undefined && modifiedTime(directory) < replacement)
      remove(directory);
  }
  const retained = records.filter(({ key, time }) => time === latest.get(key));
  const retainedHashes = new Set(retained.map(({ hash }) => hash));
  const retainedDirectories = new Set(
    retained.map(({ directory }) => directory),
  );
  const obsolete = new Set(
    records
      .filter(({ hash }) => !retainedHashes.has(hash))
      .map(({ hash }) => hash),
  );
  const targets = new Map();
  for (const record of records) {
    const names = targets.get(record.hash) ?? new Set();
    names.add(record.target).add(`lib${record.target}`);
    targets.set(record.hash, names);
  }
  // A current rlib already contains the exact object list needed by the latest
  // library. Old compiler sessions otherwise leave thousands of loose copies.
  const members = archiveMembers(join(deps, "libapp_lib.rlib"));
  const files = entries(deps);
  const sessions = new Map();
  const objectSessions = new Map();
  for (const entry of files) {
    if (!entry.isFile()) continue;
    // Incremental test/binary objects include a unit and compiler-session ID.
    // Nonincremental codegen names do not match this shape.
    const match = entry.name.match(
      /^(app_lib|agent_hub(?:_cli)?)-([a-f0-9]{16})\.([a-z0-9]+)\.([a-z0-9]+)\.rcgu\.o$/,
    );
    if (!match) continue;
    const key = `${match[1]}-${match[2]}`;
    const session = match[4];
    const time = lstatSync(join(deps, entry.name)).mtimeMs;
    const latest = sessions.get(key);
    objectSessions.set(entry.name, { key, session });
    if (
      !latest ||
      time > latest.time ||
      (time === latest.time && session > latest.session)
    )
      sessions.set(key, { session, time });
  }
  for (const entry of files) {
    if (!entry.isFile() && !entry.isDirectory()) continue;
    const path = join(deps, entry.name);
    const artifact = entry.name.match(/^(.+?)-([a-f0-9]{16})(?:\.|$)/);
    const hash =
      artifact && targets.get(artifact[2])?.has(artifact[1])
        ? artifact[2]
        : undefined;
    const object = objectSessions.get(entry.name);
    if (hash && obsolete.has(hash)) remove(path);
    else if (object && sessions.get(object.key).session !== object.session)
      remove(path);
    else if (
      entry.name.startsWith("app_lib.") &&
      objectPattern.test(entry.name)
    ) {
      // Fail closed when the current archive is absent or unreadable.
      if (members && !members.has(entry.name)) remove(path);
    }
  }
  for (const { directory } of records)
    if (!retainedDirectories.has(directory)) remove(directory);
  pruneIncremental(profile, records, remove);
}

function modifiedTime(path) {
  const stat = lstatSync(path);
  let time = stat.mtimeMs;
  if (stat.isDirectory())
    for (const entry of entries(path))
      time = Math.max(time, modifiedTime(join(path, entry.name)));
  return time;
}

function incrementalSessions(directory) {
  return entries(directory)
    .flatMap((entry) => {
      const match =
        entry.isDirectory() &&
        entry.name.match(/^(s-[a-z0-9]+-[a-z0-9]+)-[a-z0-9]+$/);
      if (!match) return [];
      const path = join(directory, entry.name);
      return [
        {
          path,
          lock: join(directory, `${match[1]}.lock`),
          time: modifiedTime(path),
          working: entry.name.endsWith("-working"),
        },
      ];
    })
    .sort((a, b) => b.time - a.time || a.path.localeCompare(b.path));
}

function pruneIncremental(profile, records, remove) {
  const directory = join(profile, "incremental");
  // build_script_build is shared by multiple packages and does not identify
  // which package owns a cache directory.
  const known = new Set([
    "app_lib",
    "agent_hub",
    "agent_hub_cli",
    ...records.map((r) => r.target),
  ]);
  const groups = new Map();
  for (const entry of entries(directory)) {
    const name =
      entry.isDirectory() &&
      entry.name.match(/^([a-zA-Z0-9_]+)-[a-z0-9]+$/)?.[1];
    if (!known.has(name)) continue;
    const path = join(directory, entry.name);
    const sessions = incrementalSessions(path);
    const completed = sessions.find((session) => !session.working);
    const group = groups.get(name) ?? [];
    group.push({
      path,
      sessions,
      time: sessions.length
        ? (completed?.time ?? -Infinity)
        : modifiedTime(path),
    });
    groups.set(name, group);
  }
  for (const group of groups.values()) {
    group.sort((a, b) => b.time - a.time || a.path.localeCompare(b.path));
    for (const old of group.slice(1)) remove(old.path);
    const retained = group[0].sessions.find((session) => !session.working);
    for (const session of group[0].sessions) {
      if (session === retained) continue;
      remove(session.path);
      if (session.lock !== retained?.lock && existsSync(session.lock))
        remove(session.lock);
    }
  }
}

// Preserve everything after the numeric version: installer suffixes such as
// -x64.msi or -1.aarch64.rpm are not semver prerelease identifiers.
const versionPattern = /\d+\.\d+\.\d+/;
const bundlePattern = /\.(?:dmg|exe|msi|AppImage|deb|rpm|app\.tar\.gz)$/;

function collectBundles(directory, groups) {
  for (const entry of entries(directory)) {
    const path = join(directory, entry.name);
    if (entry.isDirectory() && entry.name.endsWith(".app")) {
      const group = groups.get(entry.name) ?? [];
      group.push({ path, version: "0.0.0", time: lstatSync(path).mtimeMs });
      groups.set(entry.name, group);
    } else if (entry.isDirectory()) collectBundles(path, groups);
    else if (entry.isFile() && bundlePattern.test(entry.name)) {
      const version = entry.name.match(versionPattern);
      if (!version) continue;
      const key = entry.name.replace(versionPattern, "{version}");
      const group = groups.get(key) || [];
      group.push({
        path,
        version: version[0],
        product: entry.name.slice(0, version.index).match(/^(.+)[_-]$/)?.[1],
        time: lstatSync(path).mtimeMs,
      });
      groups.set(key, group);
    }
  }
}

function retireBundle(path, remove) {
  if (remove(path) && existsSync(`${path}.sig`)) remove(`${path}.sig`);
}

function pruneBundles(directories, remove) {
  const groups = new Map();
  for (const directory of directories) collectBundles(directory, groups);
  for (const group of groups.values()) {
    group.sort(
      (a, b) =>
        rcompare(a.version, b.version) ||
        b.time - a.time ||
        a.path.localeCompare(b.path),
    );
    for (const old of group.slice(1)) retireBundle(old.path, remove);
  }
}

function pruneOldReleaseBundles(targets, remove) {
  const groups = new Map();
  for (const target of targets) {
    for (const architecture of [
      undefined,
      ...entries(target)
        .filter(
          (entry) =>
            entry.isDirectory() &&
            entry.name !== "debug" &&
            entry.name !== "release",
        )
        .map((entry) => entry.name),
    ]) {
      const profile = matchingProfile(target, architecture, "release");
      if (profile) collectBundles(join(profile, "bundle"), groups);
    }
  }
  const installers = [...groups.values()]
    .flat()
    .filter(({ product }) => product);
  const newest = new Map();
  for (const { product, version } of installers) {
    const previous = newest.get(product);
    if (!previous || rcompare(version, previous) < 0)
      newest.set(product, version);
  }
  for (const { path, product, version } of installers)
    if (version !== newest.get(product)) retireBundle(path, remove);
}

function productVariants(targetDir, productId) {
  if (!productId || !dirname(targetDir).endsWith("-products")) return [];
  const isVariant = (name) =>
    name.startsWith(`${productId}-`) &&
    /^[a-f0-9]{12}$/.test(name.slice(productId.length + 1));
  if (!isVariant(basename(targetDir))) return [];
  return entries(dirname(targetDir))
    .filter((entry) => entry.isDirectory() && isVariant(entry.name))
    .map((entry) => join(dirname(targetDir), entry.name))
    .filter(
      (path) =>
        path !== targetDir &&
        entries(path).some(
          (entry) => entry.name === "CACHEDIR.TAG" && entry.isFile(),
        ),
    );
}

function matchingProfile(target, architecture, name) {
  if (
    architecture &&
    !entries(target).some(
      (entry) => entry.name === architecture && entry.isDirectory(),
    )
  )
    return undefined;
  const root = architecture ? join(target, architecture) : target;
  if (
    !entries(root).some((entry) => entry.name === name && entry.isDirectory())
  )
    return undefined;
  return join(root, name);
}

function bundleHasRetainedFiles(directory, removed) {
  if (removed.has(directory)) return false;
  return entries(directory).some((entry) => {
    const path = join(directory, entry.name);
    if (removed.has(path)) return false;
    return !entry.isDirectory() || bundleHasRetainedFiles(path, removed);
  });
}

/** Keep the latest artifacts per target/profile/mode, retiring historical feature variants. */
export function pruneBuildCache({
  targetDir = cargoTargetDir(),
  productId,
  dryRun = false,
  latestReleaseOnly = false,
  before = Date.now(),
  isBuildActive = cargoBuildActive,
} = {}) {
  if (!dryRun && isBuildActive()) return [];
  if (existsSync(targetDir) && lstatSync(targetDir).isSymbolicLink()) return [];
  const removed = new Set();
  const remove = (path) => {
    if (updatedSince(path, before)) return false;
    removed.add(path);
    return true;
  };
  const variants = productVariants(targetDir, productId);
  if (latestReleaseOnly)
    pruneOldReleaseBundles([targetDir, ...variants], remove);
  const architectures = [undefined];
  for (const entry of entries(targetDir))
    if (
      entry.isDirectory() &&
      entry.name !== "debug" &&
      entry.name !== "release"
    )
      architectures.push(entry.name);
  for (const architecture of architectures) {
    for (const name of ["debug", "release"]) {
      const profile = matchingProfile(targetDir, architecture, name);
      if (!profile) continue;
      pruneProfile(profile, remove);
      const hasDesktop = entries(profile).some(
        (entry) => entry.isFile() && /^agent-hub(?:\.exe)?$/.test(entry.name),
      );
      const oldProfiles = hasDesktop
        ? variants
            .map((target) => matchingProfile(target, architecture, name))
            .filter(Boolean)
        : [];
      pruneBundles(
        [profile, ...oldProfiles].map((path) => join(path, "bundle")),
        remove,
      );
      for (const old of oldProfiles) {
        if (!bundleHasRetainedFiles(join(old, "bundle"), removed)) remove(old);
      }
    }
  }
  // Plan first: an unreadable archive/fingerprint must not cause a partial
  // cleanup. Never remove an entry updated since the invoking build started.
  const paths = [...removed].filter((path) => !updatedSince(path, before));
  if (!dryRun && isBuildActive()) return [];
  if (!dryRun)
    for (const path of paths) rmSync(path, { recursive: true, force: true });
  return paths;
}

export function cleanupBuildCache(options) {
  try {
    if (!options?.dryRun && (options?.isBuildActive ?? cargoBuildActive)()) {
      (options?.reportToStderr ? console.error : console.log)(
        "构建缓存：检测到 Cargo 编译仍在运行，本次跳过清理；空闲后运行 npm run app:prune。",
      );
      return 0;
    }
    const paths = pruneBuildCache(options);
    (options?.reportToStderr ? console.error : console.log)(
      `构建缓存：${options?.dryRun ? "可清理" : "已清理"} ${paths.length} 项历史产物，保留最新构建和共享依赖。`,
    );
    return 0;
  } catch (error) {
    console.error(`构建缓存清理未完成：${error.message}`);
    return 1;
  }
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const args = process.argv.slice(2);
  if (args.some((arg) => arg !== "--dry-run")) {
    console.error("用法：node scripts/app/build-cache.mjs [--dry-run]");
    process.exitCode = 1;
  } else
    process.exitCode = cleanupBuildCache({
      dryRun: args.includes("--dry-run"),
    });
}
