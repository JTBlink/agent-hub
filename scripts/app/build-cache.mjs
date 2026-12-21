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
  realpathSync,
  rmSync,
  statSync,
} from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { rcompare } from "semver";
import {
  cargoBuildActive,
  runningExecutables,
} from "./build-cache-activity.mjs";
import { readLinkedObjects as linkedObjects } from "./build-cache-link-map.mjs";
import { pruneReferencedUnits } from "./build-cache-references.mjs";

const ROOT = repositoryRoot;
const cargoHash = "[a-f0-9]{16}";
const packagePattern = new RegExp(`^([a-zA-Z0-9_-]+)-(${cargoHash})$`);
const unitPattern = new RegExp(`^(${cargoHash})$`);
const targetPattern = /^(?:test-)?(?:lib|bin|integration-test|example)-(.+)$/;
const buildScriptPattern = /^(?:run-)?build-script-build-script-build$/;
const objectPattern = /^(?:app_lib|agent_hub(?:_cli)?)(?:[.-]).*\.rcgu\.o$/;

export { cargoTargetDir };

function entries(directory) {
  if (!existsSync(directory)) return [];
  // Never follow directory links while finding disposable build artifacts.
  if (lstatSync(directory).isSymbolicLink()) return [];
  return readdirSync(directory, { withFileTypes: true });
}

const fileIdentity = ({ dev, ino }) => `${dev}:${ino}`;

function protectedContents(path, before, activeFiles) {
  const stat = lstatSync(path);
  if (stat.mtimeMs > before) return true;
  if (stat.isFile() && activeFiles.has(fileIdentity(stat))) return true;
  return (
    stat.isDirectory() &&
    entries(path).some((entry) =>
      protectedContents(join(path, entry.name), before, activeFiles),
    )
  );
}

/** Read ar member names without loading the (potentially very large) library. */
function archiveMembers(path) {
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (!stat?.isFile()) return null;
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
    const length = stat.size;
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

function hasCoreScriptOutput(directory, stamp, time) {
  const run = stamp.startsWith("run-");
  if (
    run &&
    !lstatSync(join(directory, "out"), { throwIfNoEntry: false })?.isDirectory()
  )
    return false;
  const output = join(directory, run ? "run" : "out");
  const names = run
    ? ["root-output"]
    : ["build_script_build", "build_script_build.exe"];
  return entries(output).some(
    (entry) =>
      entry.isFile() &&
      names.includes(entry.name) &&
      lstatSync(join(output, entry.name)).mtimeMs <= time,
  );
}

function readFingerprint(path) {
  return JSON.parse(readFileSync(path, "utf8"), (_, value, context) =>
    Number.isInteger(value) && !Number.isSafeInteger(value)
      ? BigInt(context.source)
      : value,
  );
}

function fingerprintDependencies(deps = []) {
  return deps
    .filter(([, name]) =>
      ["app_lib", "build_script_build", "agent_hub_core"].includes(name),
    )
    .map(([, name, , fingerprint]) => `${name}:${fingerprint}`);
}

function fingerprints(root, pattern, nestedPackage) {
  const nested = nestedPackage !== undefined;
  return entries(root).flatMap((entry) => {
    const match = entry.isDirectory() && entry.name.match(pattern);
    if (!match) return [];
    const packageName = nestedPackage ?? match[1];
    const directory = join(root, entry.name);
    const fingerprintDir = nested ? join(directory, "fingerprint") : directory;
    const fingerprintEntries = entries(fingerprintDir);
    const files = new Set(
      fingerprintEntries
        .filter((file) => file.isFile())
        .map((file) => file.name),
    );
    const descriptors = [...files].filter((name) => name.endsWith(".json"));
    const readOnly = !["agent-hub", "agent-hub-core"].includes(packageName);
    const stamps = new Set(descriptors.map((name) => name.slice(0, -5)));
    if (files.has("invoked.timestamp"))
      for (const name of files)
        if (name.startsWith("output-")) stamps.add(name.slice(7));
    // A nested unit can be retired as a whole only if it has one owner.
    if (readOnly || (nested && stamps.size !== 1)) {
      const dependencies = descriptors.flatMap((name) =>
        fingerprintDependencies(
          readFingerprint(join(fingerprintDir, name)).deps,
        ),
      );
      return dependencies.length ? [{ dependencies }] : [];
    }
    return [...stamps].flatMap((stamp) => {
      const script = buildScriptPattern.test(stamp);
      const target = script
        ? "build_script_build"
        : stamp.match(targetPattern)?.[1];
      if (!target) return [];
      const coreLibrary =
        packageName === "agent-hub-core" && stamp === "lib-agent_hub_core";
      const appLibrary = packageName === "agent-hub" && stamp === "lib-app_lib";
      const completed =
        files.has(stamp) && lstatSync(join(fingerprintDir, stamp));
      const name = `${stamp}.json`;
      const hasDescriptor = files.has(name);
      if (completed?.size && !hasDescriptor) return [];
      if (
        !completed?.size &&
        !(script && hasDescriptor) &&
        (stamps.size !== 1 ||
          !files.has("invoked.timestamp") ||
          fingerprintEntries.length !== files.size)
      )
        return [];
      const descriptor = hasDescriptor
        ? readFingerprint(join(fingerprintDir, name))
        : undefined;
      const { profile, path: source, deps = [] } = descriptor ?? {};
      if (
        hasDescriptor &&
        typeof profile !== "bigint" &&
        !Number.isInteger(profile)
      )
        return [];
      const digest =
        (script || coreLibrary || appLibrary) && completed?.size === 16
          ? readFileSync(join(fingerprintDir, stamp), "utf8")
          : undefined;
      const dependencyName = script ? "build_script_build" : target;
      const soleOwner =
        stamps.size === 1 && fingerprintEntries.length === files.size;
      return [
        {
          directory,
          nested,
          hash: match.at(-1),
          packageName,
          stamp,
          script,
          coreLibrary,
          appLibrary,
          source,
          soleOwner,
          coreScriptOutput:
            nested &&
            soleOwner &&
            script &&
            packageName === "agent-hub-core" &&
            completed?.size > 0 &&
            hasCoreScriptOutput(directory, stamp, completed.mtimeMs),
          reference:
            digest && /^[a-f0-9]{16}$/.test(digest)
              ? `${dependencyName}:${Buffer.from(digest, "hex").readBigUInt64LE()}`
              : undefined,
          dependencies: fingerprintDependencies(deps),
          completion: completed?.size
            ? { path: join(fingerprintDir, stamp), stat: completed }
            : undefined,
          target: target.replaceAll("-", "_"),
          time: completed?.size ? completed.mtimeMs : undefined,
          key: hasDescriptor ? `${stamp}:${profile}` : undefined,
        },
      ];
    });
  });
}

function pruneLegacyExamples(
  profile,
  fingerprints,
  retained,
  canRemove,
  remove,
) {
  const directory = join(profile, "examples");
  const legacy = new Map(
    fingerprints
      .filter(({ nested, stamp }) => !nested && stamp.startsWith("example-"))
      .map((record) => [record.hash, record]),
  );
  const replacements = new Map();
  const retainedExamples = new Set();
  for (const { nested, directory, stamp, target, hash, time } of retained) {
    if (!stamp.startsWith("example-")) continue;
    retainedExamples.add(`${target}-${hash}`);
    if (!nested) continue;
    const output = join(directory, "out");
    for (const entry of entries(output)) {
      if (!entry.isFile() || lstatSync(join(output, entry.name)).mtimeMs > time)
        continue;
      const kind =
        entry.name === target || entry.name === `${target}.exe`
          ? "build"
          : entry.name === `lib${target}-${hash}.rmeta`
            ? "check"
            : undefined;
      if (!kind) continue;
      const key = `${target}:${kind}`;
      replacements.set(key, Math.max(replacements.get(key) ?? -Infinity, time));
    }
  }

  const groups = new Map();
  for (const entry of entries(directory)) {
    if (!entry.isFile()) continue;
    const match = entry.name.match(/^(.+)-([a-f0-9]{16})(.*)$/);
    if (!match) continue;
    const [, stem, hash, suffix] = match;
    const target =
      suffix === ".rmeta" && stem.startsWith("lib") ? stem.slice(3) : stem;
    const key = `${target}-${hash}`;
    if (retainedExamples.has(key)) continue;
    const group = groups.get(key) ?? {
      target,
      hash,
      suffixes: new Set(),
      paths: [],
    };
    group.suffixes.add(suffix);
    group.paths.push(join(directory, entry.name));
    groups.set(key, group);
  }

  const blocked = new Set();
  const latest = new Map(retained.map(({ key, time }) => [key, time]));
  for (const { target, hash, suffixes, paths } of groups.values()) {
    const record = legacy.get(hash);
    const kind = suffixes.has("") || suffixes.has(".exe") ? "build" : "check";
    // Without a legacy fingerprint, require a dep-info file and a recognizable
    // output of the same kind as the successful nested unit.
    const replacement = record
      ? record.time === undefined || record.target !== target
        ? undefined
        : latest.get(record.key)
      : suffixes.has(".d") && (kind === "build" || suffixes.has(".rmeta"))
        ? replacements.get(`${target}:${kind}`)
        : undefined;
    const recognized = [...suffixes].every(
      (suffix) =>
        ["", ".exe", ".d", ".rmeta", ".pdb"].includes(suffix) ||
        suffix.endsWith(".rcgu.o"),
    );
    if (replacement === undefined || (record && record.time >= replacement))
      continue;
    if (
      !recognized ||
      paths.some(
        (path) => !canRemove(path) || modifiedTime(path) >= replacement,
      )
    ) {
      if (record) blocked.add(record.directory);
      continue;
    }
    for (const path of paths) remove(path);
  }
  return blocked;
}

function pruneProfile(profile, canRemove, remove, readLinkedObjects, evidence) {
  const deps = join(profile, "deps");
  const allFingerprints = fingerprints(
    join(profile, ".fingerprint"),
    packagePattern,
  );
  const build = join(profile, "build");
  // Newer Cargo layouts store outputs beside the nested unit fingerprint.
  for (const entry of entries(build))
    if (entry.isDirectory())
      allFingerprints.push(
        ...fingerprints(join(build, entry.name), unitPattern, entry.name),
      );

  const fingerprintsInProfile = allFingerprints.filter(
    ({ script, packageName }) => !script && packageName === "agent-hub",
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
  const retained = records.filter(({ key, time }) => time === latest.get(key));
  const protectedExamples = pruneLegacyExamples(
    profile,
    fingerprintsInProfile,
    retained,
    canRemove,
    remove,
  );
  const retainedHashes = new Set(retained.map(({ hash }) => hash));
  const retainedDirectories = new Set(
    retained.map(({ directory }) => directory),
  );
  const obsolete = new Set(
    records
      .filter(({ hash }) => !retainedHashes.has(hash))
      .map(({ hash }) => hash),
  );
  const legacyAppLibraries = new Map(
    records
      .filter(
        ({ appLibrary, nested, hash }) =>
          appLibrary && !nested && obsolete.has(hash),
      )
      .map(({ hash }) => [hash, []]),
  );
  const targets = new Map();
  for (const { hash, target } of fingerprintsInProfile) {
    const names = targets.get(hash) ?? new Set();
    names.add(target).add(`lib${target}`);
    targets.set(hash, names);
  }
  const depsStat = lstatSync(deps, { throwIfNoEntry: false });
  if (depsStat?.isDirectory()) evidence.push({ path: deps, stat: depsStat });
  const files = entries(deps);
  const completedLibraries = new Set(
    retained
      .filter(
        (record) =>
          record.appLibrary && hasAppLibraryOutput(record, deps, files),
      )
      .map(({ key }) => key),
  );
  const legacyCandidates = fingerprintsInProfile.filter(
    ({ nested, hash, time }) =>
      !nested && (obsolete.has(hash) || time === undefined),
  );
  const legacyHashes = new Set(legacyCandidates.map(({ hash }) => hash));
  const protectedLegacyHashes = new Set(
    legacyCandidates
      .filter(({ directory }) => !canRemove(directory))
      .map(({ hash }) => hash),
  );
  const artifactHashes = new Map();
  for (const entry of files) {
    if (!entry.isFile() && !entry.isDirectory()) continue;
    const artifact = entry.name.match(/^(.+?)-([a-f0-9]{16})(?:\.|$)/);
    if (!artifact || !targets.get(artifact[2])?.has(artifact[1])) continue;
    const hash = artifact[2];
    artifactHashes.set(entry.name, hash);
    // A legacy unit spans the fingerprint directory and separately stored
    // outputs. Keep them together when any member is active or has changed.
    if (legacyHashes.has(hash) && !canRemove(join(deps, entry.name)))
      protectedLegacyHashes.add(hash);
  }

  const legacyFailures = new Map();
  for (const {
    directory,
    hash,
    key,
    nested,
    stamp,
    time,
  } of fingerprintsInProfile) {
    if (time !== undefined || (!nested && protectedLegacyHashes.has(hash)))
      continue;
    // Require a later success before retiring a unit that never completed.
    const replacement = key ? latest.get(key) : latestByTarget.get(stamp);
    if (replacement === undefined || modifiedTime(directory) >= replacement)
      continue;
    if (!remove(directory) || nested || retainedHashes.has(hash)) continue;
    legacyFailures.set(hash, replacement);
  }
  // A current rlib already contains the exact object list needed by the latest
  // library. Old compiler sessions otherwise leave thousands of loose copies.
  recordCoreOutputs(allFingerprints, deps, files);
  const members = files.some(
    (entry) => entry.name === "libapp_lib.rlib" && entry.isFile(),
  )
    ? archiveMembers(join(deps, "libapp_lib.rlib"))
    : null;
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
    const hash = artifactHashes.get(entry.name);
    if (protectedLegacyHashes.has(hash)) continue;
    const object = objectSessions.get(entry.name);
    if (hash && legacyFailures.has(hash)) {
      if (modifiedTime(path) < legacyFailures.get(hash)) remove(path);
    } else if (hash && obsolete.has(hash)) {
      const library = legacyAppLibraries.get(hash);
      if (library) library.push(path);
      else remove(path);
    } else if (object && sessions.get(object.key).session !== object.session)
      remove(path);
    else if (
      entry.name.startsWith("app_lib.") &&
      objectPattern.test(entry.name)
    ) {
      // Fail closed when the current archive is absent or unreadable.
      if (members && !members.has(entry.name)) remove(path);
    }
  }
  for (const record of records) {
    const { appLibrary, directory, nested, hash, key, reference, soleOwner } =
      record;
    if (
      !retainedDirectories.has(directory) &&
      !protectedExamples.has(directory) &&
      (nested || !protectedLegacyHashes.has(hash))
    ) {
      if (appLibrary) {
        // Keep the legacy fingerprint until its separate outputs are removed.
        const paths = [
          ...(nested ? [] : (legacyAppLibraries.get(hash) ?? [])),
          directory,
        ];
        if (
          reference &&
          soleOwner &&
          completedLibraries.has(key) &&
          paths.every(canRemove)
        )
          record.retirement = paths;
      } else remove(directory);
    }
  }
  for (const record of retained)
    if (record.nested && !record.appLibrary)
      pruneObjectSessions(record, remove, readLinkedObjects, evidence);
  const metadata = coreMetadata(allFingerprints);
  pruneIncremental(profile, records, metadata, remove, evidence);
  return allFingerprints;
}

function hasAppLibraryOutput({ directory, nested, hash, time }, deps, files) {
  const output = nested ? join(directory, "out") : deps;
  const untagged = /^(?:lib)?app_lib\.(?:a|dll|dylib|lib|rlib|so)$/;
  const tagged = new RegExp(
    `^(?:lib)?app_lib-${hash}\\.(?:a|dll|dylib|lib|rlib|rmeta|so)$`,
  );
  return (nested ? entries(output) : files).some((entry) => {
    if (
      !entry.isFile() ||
      !(tagged.test(entry.name) || (nested && untagged.test(entry.name)))
    )
      return false;
    const stat = lstatSync(join(output, entry.name));
    return stat.size > 0 && stat.mtimeMs <= time;
  });
}

function recordCoreOutputs(records, deps, files) {
  const legacy = new Map();
  const libraryKind = (name) => (name.endsWith(".rlib") ? "build" : "check");
  for (const record of records) {
    if (
      !record.coreLibrary ||
      !record.reference ||
      (typeof record.source !== "bigint" && !Number.isInteger(record.source))
    )
      continue;
    const stem = `agent_hub_core-${record.hash}`;
    if (record.nested) {
      const out = join(record.directory, "out");
      const files = new Set(
        entries(out)
          .filter((entry) => entry.isFile())
          .map((entry) => entry.name),
      );
      const library = [`lib${stem}.rlib`, `lib${stem}.rmeta`].find((name) =>
        files.has(name),
      );
      if (library && lstatSync(join(out, library)).mtimeMs <= record.time) {
        record.outputs = [record.directory];
        record.outputKind = libraryKind(library);
      }
    } else if (record.soleOwner) {
      legacy.set(stem, { record, paths: [], library: undefined });
    }
  }
  for (const entry of files) {
    const match = entry.name.match(
      /^(lib)?(agent_hub_core-[a-f0-9]{16})(?:\.(.*))?$/,
    );
    const group = match && legacy.get(match[2]);
    if (!group) continue;
    const path = join(deps, entry.name);
    const [, library, stem, suffix = ""] = match;
    const isLibrary = library && ["rmeta", "rlib"].includes(suffix);
    // An unexpected entry with this hash makes the legacy unit ambiguous.
    if (
      !entry.isFile() ||
      !(
        isLibrary ||
        (!library && (suffix === "d" || suffix.endsWith(".rcgu.o")))
      )
    ) {
      legacy.delete(stem);
      continue;
    }
    if (isLibrary && (!group.library || suffix === "rlib"))
      group.library = path;
    group.paths.push(path);
  }
  for (const { record, paths, library } of legacy.values())
    if (library && lstatSync(library).mtimeMs <= record.time) {
      record.legacyDeps = deps;
      record.outputs = [record.directory, ...paths];
      record.outputKind = libraryKind(library);
    }
}

// A crate name alone cannot distinguish different Core sources or profiles.
// Match rustc's incremental metadata to a successful Cargo output by inode.
function coreMetadata(records) {
  const metadata = new Map();
  for (const record of records) {
    if (
      !record.coreLibrary ||
      !record.outputs ||
      !record.soleOwner ||
      !record.source
    )
      continue;
    const output = record.legacyDeps ?? join(record.directory, "out");
    const path = join(output, `libagent_hub_core-${record.hash}.rmeta`);
    const stat = lstatSync(path, { throwIfNoEntry: false });
    if (
      !stat?.isFile() ||
      !stat.size ||
      stat.nlink < 2 ||
      stat.mtimeMs > record.time
    )
      continue;
    const key = fileIdentity(stat);
    metadata.set(key, metadata.has(key) ? null : { path, stat });
  }
  return metadata;
}

function pruneObjectSessions(
  { directory, stamp, target, hash, time, coreLibrary, legacyDeps, outputs },
  remove,
  readLinkedObjects,
  evidence,
) {
  // Legacy Core outputs were already grouped and checked for ambiguous siblings.
  const output = legacyDeps ?? join(directory, "out");
  const files = new Set(
    legacyDeps
      ? outputs.slice(1).map((path) => basename(path))
      : entries(output)
          .filter((entry) => entry.isFile())
          .map((entry) => entry.name),
  );
  const stem =
    coreLibrary || stamp.startsWith("test-") ? `${target}-${hash}` : target;
  const objects = new Map();
  for (const name of files) {
    if (!name.startsWith(`${stem}.`)) continue;
    const match = name
      .slice(stem.length)
      .match(/^\.[a-z0-9]+\.([a-z0-9]+)\.rcgu\.o$/);
    if (match) objects.set(name, match[1]);
  }
  if (new Set(objects.values()).size < 2) return;

  // A linked output provides evidence even when reused objects have the same
  // mtimes as older sessions. Preserve ambiguous or unavailable sessions.
  const archive = `lib${coreLibrary ? stem : target}.rlib`;
  let references;
  const path = join(output, archive);
  const stat = files.has(archive) && lstatSync(path);
  if (stat && stat.mtimeMs <= time) {
    evidence.push({ path, stat });
    references = archiveMembers(path);
  } else if (files.has(stem) && lstatSync(join(output, stem)).mtimeMs <= time) {
    const canonicalOutput = realpathSync(output);
    references = readLinkedObjects(join(output, stem))
      .filter((path) => [output, canonicalOutput].includes(dirname(path)))
      .map((path) => basename(path));
  }
  const retained = new Set();
  for (const reference of references ?? []) {
    const session = objects.get(reference);
    if (session) retained.add(session);
  }
  if (!retained.size) return;
  for (const [name, session] of objects)
    if (!retained.has(session)) remove(join(output, name));
}

function modifiedTime(path) {
  const stat = lstatSync(path);
  let time = stat.mtimeMs;
  if (stat.isDirectory())
    for (const entry of entries(path))
      time = Math.max(time, modifiedTime(join(path, entry.name)));
  return time;
}

const incrementalMetadata = "metadata.rmeta";
const incrementalOutput =
  /^(?:dep-graph\.bin|query-cache\.bin|work-products\.bin|.+\.(?:o|obj))$/;

const isMetadata = (entry) => entry.name === incrementalMetadata;
const isIncrementalFile = (entry) =>
  entry.isFile() && (isMetadata(entry) || incrementalOutput.test(entry.name));

function incrementalSessions(directory) {
  return entries(directory)
    .flatMap((entry) => {
      const match =
        entry.isDirectory() &&
        entry.name.match(/^(s-[a-z0-9]+-[a-z0-9]+)-[a-z0-9]+$/);
      if (!match) return [];
      const path = join(directory, entry.name);
      const working = entry.name.endsWith("-working");
      // Restores and maintenance can touch a directory long after compilation.
      // Only a nonempty compiler output can establish a completed session.
      let completion;
      for (const file of entries(path)) {
        if (!isIncrementalFile(file)) return [];
        if (working || isMetadata(file)) continue;
        const output = join(path, file.name);
        const stat = lstatSync(output);
        if (
          stat.size &&
          (!completion || stat.mtimeMs > completion.stat.mtimeMs)
        )
          completion = { path: output, stat };
      }
      if (!working && !completion) return [];
      return [
        {
          path,
          lock: join(directory, `${match[1]}.lock`),
          completion,
          time: completion?.stat.mtimeMs ?? -Infinity,
          working,
        },
      ];
    })
    .sort((a, b) => b.time - a.time || a.path.localeCompare(b.path));
}

function pruneIncremental(profile, records, metadata, remove, evidence) {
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
    const core = name === "agent_hub_core";
    if (core ? !metadata.size : !known.has(name)) continue;
    const path = join(directory, entry.name);
    // A restore can insert a sibling session and reset the directory mtime.
    const workspace = {
      path,
      stat: lstatSync(path),
      sessions: incrementalSessions(path),
    };
    const { sessions } = workspace;
    if (!sessions.length) continue;
    const completed = sessions.find((session) => !session.working);
    if (core) {
      if (!completed || sessions.length < 2) continue;
      const file = join(completed.path, incrementalMetadata);
      const stat = lstatSync(file, { throwIfNoEntry: false });
      const owner = stat?.isFile() && metadata.get(fileIdentity(stat));
      if (!owner) continue;
      evidence.push(owner, { path: file, stat }, completed.completion);
      retireIncrementalSessions(workspace, completed, remove, evidence);
      continue;
    }
    const group = groups.get(name) ?? [];
    group.push({
      ...workspace,
      completed,
      time: completed?.time ?? -Infinity,
    });
    groups.set(name, group);
  }
  for (const group of groups.values()) {
    group.sort((a, b) => b.time - a.time || a.path.localeCompare(b.path));
    const retained = group[0].completed;
    if (!retained) continue;
    evidence.push(retained.completion);
    for (const workspace of group)
      retireIncrementalSessions(workspace, retained, remove, evidence);
  }
}

function retireIncrementalSessions(workspace, retained, remove, evidence) {
  const { path, sessions } = workspace;
  // The replacement may be in a different workspace from the stale sessions.
  const hasOlder = sessions.some((session) => session.time < retained.time);
  if (hasOlder || sessions.includes(retained)) evidence.push(workspace);
  if (!hasOlder) return;
  const directories = new Set(sessions.map((session) => session.path));
  const locks = new Set(sessions.map((session) => session.lock));
  if (
    sessions.every((session) => session.time < retained.time) &&
    entries(path).every((entry) =>
      entry.isDirectory()
        ? directories.has(join(path, entry.name))
        : entry.isFile() && locks.has(join(path, entry.name)),
    )
  ) {
    remove(path);
    return;
  }
  for (const session of sessions) {
    if (session.time >= retained.time) continue;
    const lock = lstatSync(session.lock, { throwIfNoEntry: false });
    const retireLock = session.lock !== retained.lock && lock?.isFile();
    if (lock && !lock.isFile()) continue;
    if (retireLock) remove(session.path, session.lock);
    else remove(session.path);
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
  const signature = `${path}.sig`;
  const stat = lstatSync(signature, { throwIfNoEntry: false });
  if (!stat) remove(path);
  else if (stat.isFile()) remove(path, signature);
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

function activeArtifacts(executables) {
  const paths = new Set();
  const files = new Set();
  for (let path of executables) {
    const stat = statSync(path, { throwIfNoEntry: false });
    if (stat?.isFile()) files.add(fileIdentity(stat));
    if (process.platform === "win32") path = path.toLowerCase();
    while (!paths.has(path)) {
      paths.add(path);
      const parent = dirname(path);
      if (parent === path) break;
      path = parent;
    }
  }
  return { paths, files };
}

// A restored output can reorder even tied, retained sessions without changing
// the workspace mtime. Reuse the planner's recognition and ordering rules.
function sessionsChanged(path, sessions) {
  const current = incrementalSessions(path);
  return (
    current.length !== sessions.length ||
    current.some(
      (session, i) =>
        session.path !== sessions[i].path || session.time !== sessions[i].time,
    )
  );
}

function evidenceChanged({ path, stat, sessions }) {
  const current = lstatSync(path, { throwIfNoEntry: false });
  return (
    !current ||
    ["dev", "ino", "mode", "size", "mtimeMs", "ctimeMs"].some(
      (field) => current[field] !== stat[field],
    ) ||
    (sessions !== undefined && sessionsChanged(path, sessions))
  );
}

/** Keep the latest artifacts per target/profile/mode, retiring historical feature variants. */
export function pruneBuildCache({
  targetDir = cargoTargetDir(),
  productId,
  dryRun = false,
  latestReleaseOnly = false,
  before = Date.now(),
  isBuildActive = cargoBuildActive,
  activeExecutables = runningExecutables,
  readLinkedObjects = linkedObjects,
  onDeferred,
} = {}) {
  const defer = (reason) => {
    onDeferred?.(reason);
    return [];
  };
  if (!dryRun && isBuildActive()) return defer("检测到 Cargo 编译仍在运行");
  if (!lstatSync(targetDir, { throwIfNoEntry: false })?.isDirectory())
    return [];
  const variants = productVariants(targetDir, productId);
  const cacheRoot = variants.length ? dirname(targetDir) : targetDir;
  const realCacheRoot = realpathSync(cacheRoot);
  const isProtected = (paths, path) => {
    const canonical = resolve(realCacheRoot, relative(cacheRoot, path));
    return [resolve(path), canonical].some((candidate) =>
      paths.has(
        process.platform === "win32" ? candidate.toLowerCase() : candidate,
      ),
    );
  };
  const active = activeArtifacts(activeExecutables());
  const canRemoveWith = (path, snapshot) =>
    !isProtected(snapshot.paths, path) &&
    !protectedContents(path, before, snapshot.files);
  const canRemove = (path) => canRemoveWith(path, active);
  const removed = new Set();
  const remove = (...paths) => {
    if (!paths.every(canRemove)) return false;
    for (const path of paths) removed.add(path);
    return true;
  };
  if (latestReleaseOnly)
    pruneOldReleaseBundles([targetDir, ...variants], remove);
  const architectures = [undefined];
  const profiles = [];
  const evidence = [];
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
      profiles.push(
        pruneProfile(profile, canRemove, remove, readLinkedObjects, evidence),
      );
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
  // Retired units cannot keep their dependencies alive. An ambiguous legacy
  // fingerprint may still describe outputs that were not scheduled for removal.
  const remainingProfiles = profiles.map((profile) =>
    profile.filter(
      ({ nested, directory, soleOwner }) =>
        !(nested || soleOwner) || !removed.has(directory),
    ),
  );
  const retired = pruneReferencedUnits(remainingProfiles, canRemove, remove);
  if (!retired) return defer("构建产物状态有变化");
  const legacyMembers = [];
  for (const profile of profiles) {
    for (const record of profile) {
      if (record.completion) evidence.push(record.completion);
      if (retired.has(record)) continue;
      const core = record.coreLibrary && record.outputs;
      const app = record.nested && record.appLibrary && record.completion;
      if (!core && !app) continue;
      if (record.legacyDeps) {
        if (
          !record.source ||
          record.outputKind !== "build" ||
          !record.outputs.every(canRemove)
        )
          continue;
        legacyMembers.push(...record.outputs);
      }
      pruneObjectSessions(record, remove, readLinkedObjects, evidence);
    }
  }
  // Plan first: an unreadable archive/fingerprint must not cause a partial
  // cleanup. Never remove an entry updated since the invoking build started.
  const paths = [...removed];
  const current =
    !dryRun && paths.length ? activeArtifacts(activeExecutables()) : active;
  if (!dryRun && isBuildActive()) return defer("检测到 Cargo 编译仍在运行");
  if (
    paths.some((path) => !canRemoveWith(path, current)) ||
    (!dryRun &&
      paths.length &&
      (evidence.some(evidenceChanged) ||
        legacyMembers.some((path) => !canRemoveWith(path, current))))
  )
    return defer("构建产物状态有变化");
  if (!dryRun)
    for (const path of paths) rmSync(path, { recursive: true, force: true });
  return paths;
}

const waitForRetry = (ms) =>
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

export function cleanupBuildCache({
  before,
  dryRun = false,
  reportToStderr = false,
  retryTimeoutMs = 5 * 60_000,
  pause = waitForRetry,
  ...options
} = {}) {
  const report = reportToStderr ? console.error : console.log;
  const deadline = performance.now() + retryTimeoutMs;
  let cutoff = before;
  let removed = 0;
  let waiting = false;
  try {
    while (true) {
      let deferred;
      try {
        removed += pruneBuildCache({
          ...options,
          dryRun,
          before: cutoff,
          onDeferred: (reason) => {
            deferred = reason;
          },
        }).length;
      } catch (error) {
        // A concurrent build or cleanup can move a file during the scan.
        if (error.code !== "ENOENT") throw error;
        deferred = "构建产物状态有变化";
      }
      if (dryRun && deferred) throw new Error(`${deferred}，请重新预览`);
      if (!deferred && (dryRun || cutoff === undefined)) break;

      // The first post-build pass uses the build's cutoff. Replan from current
      // disk state to include artifacts superseded since that build started.
      cutoff = undefined;
      if (!deferred) continue;
      const remaining = deadline - performance.now();
      if (remaining <= 0)
        throw new Error(
          `等待超时：${deferred}，已清理 ${removed} 项；空闲后重试`,
        );
      if (!waiting) {
        report(`构建缓存：${deferred}，正在等待并将自动补跑。`);
        waiting = true;
      }
      pause(Math.min(2000, remaining));
    }
    report(
      `构建缓存：${dryRun ? "可清理" : "已清理"} ${removed} 项历史产物，保留最新构建和共享依赖。`,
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
