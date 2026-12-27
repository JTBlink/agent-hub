import {
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cargoTargetDir,
  cleanupBuildCache,
  pruneBuildCache as prune,
} from "../build-cache.mjs";

const pruneBuildCache = (options) =>
  prune({
    isBuildActive: () => false,
    activeExecutables: () => [],
    ...options,
  });

function changeBeforeDeletion(change) {
  let checks = 0;
  return () => {
    if (++checks === 2) change();
    return [];
  };
}

const roots = [];
afterEach(() =>
  roots.splice(0).forEach((p) => rmSync(p, { recursive: true, force: true })),
);

function fixture() {
  const root = mkdtempSync(join(tmpdir(), "build-cache-"));
  roots.push(root);
  return root;
}

function file(path, content = "artifact", time = 10) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
  utimesSync(path, time, time);
  return path;
}

function fingerprint(
  root,
  hash,
  time,
  {
    profile = "debug",
    mode = 1,
    features = "[]",
    target = "lib-app_lib",
    nested = false,
  } = {},
) {
  const directory = nested
    ? join(root, profile, "build", "agent-hub", hash, "fingerprint")
    : join(root, profile, ".fingerprint", `agent-hub-${hash}`);
  const path = join(directory, target);
  file(
    `${path}.json`,
    JSON.stringify({ profile: mode, features, rustflags: [], config: 1 }),
  );
  file(path, "0123456789abcdef", time);
  // Directory mtimes participate in the concurrent-write guard too. Use the
  // fixture's historical time instead of a fractional real-time mtime that
  // can fall after Date.now() within the same millisecond on Linux.
  utimesSync(dirname(path), time, time);
}

function coreMarker(
  root,
  hash,
  time,
  { legacy = true, profile = 1, path = 42, digest = "0123456789abcdef" } = {},
) {
  const fingerprintDir = legacy
    ? join(root, "debug/.fingerprint", `agent-hub-core-${hash}`)
    : join(root, "debug/build/agent-hub-core", hash, "fingerprint");
  const marker = join(fingerprintDir, "lib-agent_hub_core");
  file(marker, digest, time);
  file(`${marker}.json`, `{"profile":${profile},"path":${path}}`, time);
  utimesSync(fingerprintDir, time, time);
  return marker;
}

// Rust archives on macOS use BSD extended names; GNU uses a string table.
function archive(path, name, gnu = false) {
  const member = (label, body) => {
    const header = `${label.padEnd(16)}${"0".padEnd(12)}${"0".padEnd(6)}${"0".padEnd(6)}${"644".padEnd(8)}${String(body.length).padEnd(10)}\x60\n`;
    return header + body + (body.length % 2 ? "\n" : "");
  };
  file(
    path,
    "!<arch>\n" +
      (gnu
        ? member("//", `${name}/\n`) + member("/0", "object")
        : member(`#1/${name.length}`, name + "object")),
  );
}

describe("build cache retention", () => {
  it.each([false, true])(
    "protects a replaced app library referenced by a kept binary (nested: %s)",
    (nested) => {
      const root = fixture();
      const oldHash = "1111111111111111";
      const oldUnit = nested
        ? join(root, "debug/build/agent-hub", oldHash)
        : join(root, "debug/.fingerprint", `agent-hub-${oldHash}`);
      fingerprint(root, oldHash, 10, { nested });
      const oldLibrary = nested
        ? join(oldUnit, "out/libapp_lib.rlib")
        : file(join(root, "debug/deps", `libapp_lib-${oldHash}.rlib`));
      const currentObject = "app_lib.unit.current.rcgu.o";
      const oldObject = join(oldUnit, "out/app_lib.unit.stale.rcgu.o");
      if (nested) {
        archive(oldLibrary, currentObject);
        file(join(dirname(oldLibrary), currentObject));
        file(oldObject);
      }
      const newHash = "2222222222222222";
      fingerprint(root, newHash, 20, { nested: true });
      file(join(root, "debug/build/agent-hub", newHash, "out/libapp_lib.a"));
      const binary = "bin-agent-hub";
      const binaryHash = "3333333333333333";
      fingerprint(root, binaryHash, 30, { target: binary, nested: true });
      const descriptor = join(
        root,
        "debug/build/agent-hub",
        binaryHash,
        "fingerprint",
        `${binary}.json`,
      );
      const digest = Buffer.from("0123456789abcdef", "hex").readBigUInt64LE();
      file(
        descriptor,
        `{"profile":1,"deps":[[1,"app_lib",false,${digest}]]}`,
        30,
      );

      const options = { targetDir: root };
      const expectedObjects = nested ? [oldObject] : [];
      expect(pruneBuildCache({ ...options, dryRun: true })).toEqual(
        expectedObjects,
      );
      expect(pruneBuildCache(options)).toEqual(expectedObjects);
      expect(existsSync(oldLibrary)).toBe(true);
      if (nested) {
        expect(existsSync(join(dirname(oldLibrary), currentObject))).toBe(true);
        // Unlinking updates the output directory, which may be newer than a
        // millisecond-resolution cutoff in the next immediate fixture pass.
        utimesSync(dirname(oldLibrary), 10, 10);
      }

      fingerprint(root, "4444444444444444", 40, {
        target: binary,
        nested: true,
      });
      expect(pruneBuildCache(options)).toContain(oldUnit);
      expect(existsSync(oldLibrary)).toBe(false);
      expect(pruneBuildCache(options)).toEqual([]);
    },
  );

  it("keeps a usable app library when a newer fingerprint has no output", () => {
    const root = fixture();
    const oldHash = "1111111111111111";
    const newHash = "2222222222222222";
    const build = join(root, "debug/build/agent-hub");
    const oldLibrary = file(join(build, oldHash, "out/libapp_lib.a"));
    fingerprint(root, oldHash, 10, { nested: true });
    fingerprint(root, newHash, 20, { nested: true });

    const options = { targetDir: root };
    expect(pruneBuildCache(options)).toEqual([]);
    expect(existsSync(oldLibrary)).toBe(true);
    file(join(build, newHash, "out/libapp_lib.a"));
    expect(pruneBuildCache(options)).toEqual([join(build, oldHash)]);
  });

  it("protects a running file by process identity after its launch link is gone", () => {
    const root = fixture();
    const target = "bin-agent-hub";
    const oldHash = "1111111111111111";
    fingerprint(root, oldHash, 10, { target, nested: true });
    fingerprint(root, "2222222222222222", 20, { target, nested: true });
    const oldUnit = join(root, "debug/build/agent-hub", oldHash);
    const executable = file(join(oldUnit, "out/agent_hub"));
    const processHandle = join(root, "process-exe");
    symlinkSync(executable, processHandle, "file");
    const options = {
      targetDir: root,
      activeExecutables: () => [processHandle],
    };
    expect(pruneBuildCache(options)).toEqual([]);
    expect(existsSync(executable)).toBe(true);
  });

  it("keeps a superseded unit while its executable runs through a hard link", () => {
    const root = fixture();
    const target = "bin-agent-hub";
    const oldHash = "1111111111111111";
    fingerprint(root, oldHash, 10, { target, nested: true });
    fingerprint(root, "2222222222222222", 20, { target, nested: true });
    const oldUnit = join(root, "debug/build/agent-hub", oldHash);
    const executable = file(join(oldUnit, "out/agent_hub"));
    const alias = join(root, "debug/agent-hub");
    linkSync(executable, alias);

    // Only the running process should protect the unit, not a recent directory mtime.
    utimesSync(dirname(executable), 10, 10);
    utimesSync(oldUnit, 10, 10);
    const inactive = { targetDir: root, before: 30_000 };
    const options = { ...inactive, activeExecutables: () => [alias] };
    expect(pruneBuildCache({ ...options, dryRun: true })).toEqual([]);
    expect(pruneBuildCache(options)).toEqual([]);
    expect(existsSync(executable)).toBe(true);

    expect(pruneBuildCache(inactive)).toEqual([oldUnit]);
    expect(existsSync(alias)).toBe(true);
  });

  it("retires superseded Core builds and object sessions while keeping product plugin references", () => {
    const root = fixture();
    const source = "17254066119338000105";
    const core = (
      id,
      time,
      { legacy = false, metadataOnly = false, profile = 1, path = source } = {},
    ) => {
      const hash = id.repeat(16);
      const unit = join(root, "debug/build/agent-hub-core", hash);
      const output = legacy ? join(root, "debug/deps") : join(unit, "out");
      const stamp = Buffer.alloc(8);
      stamp.writeBigUInt64LE(BigInt(source) + BigInt(id));
      const fingerprintDir = dirname(
        coreMarker(root, hash, time, {
          legacy,
          profile,
          path,
          digest: stamp.toString("hex"),
        }),
      );
      const stem = `agent_hub_core-${hash}`;
      const member = `${stem}.unit.current.rcgu.o`;
      const library = join(
        output,
        `lib${stem}.${metadataOnly ? "rmeta" : "rlib"}`,
      );
      if (metadataOnly) file(library);
      else archive(library, member);
      const currentObject = file(join(output, member));
      const staleObject = file(join(output, `${stem}.unit.old.rcgu.o`));
      if (!legacy) {
        utimesSync(output, time, time);
        utimesSync(unit, time, time);
      }
      return { unit, fingerprintDir, library, currentObject, staleObject };
    };
    const otherMode = core("0", 25, { profile: 2 });
    const old = core("1", 20);
    const referenced = core("2", 21);
    const latest = core("3", 30);
    const check = core("4", 40, { metadataOnly: true });
    const otherSource = core("5", 25, { path: "987654321" });
    const legacy = core("6", 22, { legacy: true });
    const active = core("7", 23);
    const ambiguous = core("9", 24, { legacy: true });
    const unknownSidecar = file(ambiguous.library.replace(".rlib", ".unknown"));
    const consumerProfile = "aarch64-apple-darwin/debug";
    const consumer = join(
      root,
      consumerProfile,
      "build/fixture-plugin",
      "8".repeat(16),
      "fingerprint",
      "lib-fixture_plugin",
    );
    file(consumer, "0123456789abcdef", 35);
    file(
      `${consumer}.json`,
      `{"profile":1,"deps":[[1,"agent_hub_core",false,${BigInt(source) + 2n}]]}`,
      35,
    );
    const liveProcess = file(join(active.unit, "out", "running-tool"));
    const shared = file(
      join(root, "debug/deps/libserde-1111111111111111.rlib"),
    );
    const options = { targetDir: root, activeExecutables: () => [liveProcess] };

    pruneBuildCache(options);
    for (const path of [
      old.unit,
      legacy.fingerprintDir,
      legacy.library,
      legacy.currentObject,
      legacy.staleObject,
      latest.staleObject,
    ])
      expect(existsSync(path)).toBe(false);
    for (const path of [
      otherMode.library,
      referenced.library,
      latest.library,
      latest.currentObject,
      check.library,
      otherSource.library,
      active.library,
      liveProcess,
      ambiguous.library,
      unknownSidecar,
      shared,
      consumer,
    ])
      expect(existsSync(path)).toBe(true);
    expect(pruneBuildCache(options)).toEqual([]);
  });

  it("uses a retained legacy Core archive to prune only unreferenced object sessions", () => {
    const root = fixture();
    const hash = "1111111111111111";
    const marker = coreMarker(root, hash, 20);
    const deps = join(root, "debug/deps");
    const stem = `agent_hub_core-${hash}`;
    const library = join(deps, `lib${stem}.rlib`);
    const current = file(join(deps, `${stem}.unit.live.rcgu.o`), "reused", 5);
    const stale = file(join(deps, `${stem}.unit.old.rcgu.o`));
    const unknown = file(join(deps, `${stem}.unknown`));
    const options = { targetDir: root, before: 50000 };
    archive(library, `${stem}.unit.live.rcgu.o`);
    expect(pruneBuildCache(options)).toEqual([]);
    rmSync(unknown);
    utimesSync(deps, 10, 10);
    expect(
      pruneBuildCache({ ...options, activeExecutables: () => [current] }),
    ).toEqual([]);
    expect(
      pruneBuildCache({
        ...options,
        activeExecutables: changeBeforeDeletion(() => file(unknown)),
      }),
    ).toEqual([]);
    expect(existsSync(stale)).toBe(true);
    rmSync(unknown);
    expect(pruneBuildCache({ ...options, dryRun: true })).toEqual([stale]);
    expect(existsSync(stale)).toBe(true);
    expect(pruneBuildCache(options)).toEqual([stale]);
    for (const path of [library, current, marker])
      expect(existsSync(path)).toBe(true);
    expect(pruneBuildCache(options)).toEqual([]);
  });

  it("prunes superseded project build scripts while keeping referenced and shared caches", () => {
    const root = fixture();
    const compile = "build-script-build-script-build";
    const run = `run-${compile}`;
    const digest = (value) => {
      const bytes = Buffer.alloc(8);
      bytes.writeBigUInt64LE(value);
      return bytes.toString("hex");
    };
    const unit = (hash, stamp, time, value, dependency, profile = "debug") => {
      const path = join(root, profile, "build/agent-hub", hash.repeat(16));
      const marker = join(path, "fingerprint", stamp);
      file(marker, value === undefined ? "" : digest(value), time);
      const deps = dependency
        ? `[[1,"build_script_build",false,${dependency}]]`
        : "[]";
      file(`${marker}.json`, `{"profile":1,"deps":${deps}}`, time);
      if (stamp === "lib-app_lib") {
        const output = file(join(path, "out/libapp_lib.a"), "artifact", time);
        utimesSync(dirname(output), time, time);
      }
      for (const directory of [dirname(marker), path])
        utimesSync(directory, time, time);
      return path;
    };
    const prefix = 16000000000000000000n;
    const oldCompile = unit("1", compile, 10, prefix + 1n);
    const oldRun = unit("2", run, 11, prefix + 2n, prefix + 1n);
    const oldConsumer = unit("a", "lib-app_lib", 22, prefix + 11n, prefix + 2n);
    const latestConsumer = unit(
      "b",
      "lib-app_lib",
      35,
      prefix + 12n,
      prefix + 6n,
    );
    const usedCompile = unit("3", compile, 20, prefix + 3n);
    const usedRun = unit("4", run, 21, prefix + 4n, prefix + 3n);
    const latestCompile = unit("5", compile, 30, prefix + 5n);
    const latestRun = unit("6", run, 31, prefix + 6n, prefix + 5n);
    const failedCompile = unit("8", compile, 12, prefix + 8n);
    const failedRun = unit("9", run, 13, undefined, prefix + 8n);
    const consumer = unit(
      "7",
      "lib-app_lib",
      32,
      prefix + 7n,
      prefix + 4n,
      "aarch64-apple-darwin/debug",
    );
    const shared = file(
      join(root, "debug/build/serde/8888888888888888/out/cache"),
    );
    const options = { targetDir: root, before: 40_000 };

    expect(pruneBuildCache({ ...options, dryRun: true })).toEqual([
      oldConsumer,
      oldRun,
      oldCompile,
    ]);
    expect(pruneBuildCache(options)).toEqual([oldConsumer, oldRun, oldCompile]);
    for (const path of [
      usedCompile,
      usedRun,
      latestCompile,
      latestRun,
      failedCompile,
      failedRun,
      latestConsumer,
      consumer,
      shared,
    ])
      expect(existsSync(path)).toBe(true);
    expect(pruneBuildCache(options)).toEqual([]);
  });

  it("retires unreferenced Core scripts only when replaced by the same source", () => {
    const root = fixture();
    const compile = "build-script-build-script-build";
    const script = (id, time, { source, dependency, output = true }) => {
      const hash = id.toString(16).repeat(16);
      const unit = join(root, "debug/build/agent-hub-core", hash);
      const stamp = dependency ? `run-${compile}` : compile;
      const marker = join(unit, "fingerprint", stamp);
      file(marker, `${id.toString(16).padStart(2, "0")}00000000000000`, time);
      file(
        `${marker}.json`,
        JSON.stringify({
          profile: dependency ? 0 : 1,
          path: source ?? 0,
          deps: dependency
            ? [[1, "build_script_build", false, dependency]]
            : [],
        }),
        time,
      );
      if (output) {
        if (dependency) mkdirSync(join(unit, "out"));
        file(
          join(unit, dependency ? "run/root-output" : "out/build_script_build"),
          "artifact",
          time,
        );
      }
      utimesSync(dirname(marker), time, time);
      utimesSync(unit, time, time);
      return unit;
    };
    const oldCompile = script(1, 10, { source: 123 });
    const oldRun = script(2, 11, { dependency: 1 });
    const currentCompile = script(3, 20, { source: 123 });
    const currentRun = script(4, 21, { dependency: 3 });
    const otherCompile = script(5, 12, { source: 456 });
    const otherRun = script(6, 13, { dependency: 5 });
    const usedCompile = script(7, 14, { source: 123 });
    const usedRun = script(8, 15, { dependency: 7 });
    const ambiguousRun = script(9, 16, { dependency: 99 });
    const missingOutput = script(10, 30, { source: 123, output: false });
    const consumer = join(
      root,
      "aarch64-apple-darwin/debug/build/agent-hub-core",
      "b".repeat(16),
      "fingerprint/lib-agent_hub_core",
    );
    file(consumer, "0123456789abcdef", 17);
    file(
      `${consumer}.json`,
      '{"profile":1,"deps":[[1,"build_script_build",false,8]]}',
      17,
    );

    const options = { targetDir: root };
    expect(pruneBuildCache({ ...options, dryRun: true })).toEqual([
      oldRun,
      oldCompile,
    ]);
    expect(pruneBuildCache(options)).toEqual([oldRun, oldCompile]);
    for (const path of [
      currentCompile,
      currentRun,
      otherCompile,
      otherRun,
      usedCompile,
      usedRun,
      ambiguousRun,
      missingOutput,
      consumer,
    ])
      expect(existsSync(path)).toBe(true);
    expect(pruneBuildCache(options)).toEqual([]);
  });

  it.each([false, true])(
    "prunes historical objects while preserving current archive members (GNU=%s)",
    (gnu) => {
      const root = fixture();
      const deps = join(root, "debug/deps");
      const currentName = "app_lib.current.latest.rcgu.o";
      archive(join(deps, "libapp_lib.rlib"), currentName, gnu);
      const current = file(join(deps, currentName));
      const old = file(join(deps, "app_lib.old.session.rcgu.o"));
      const oldLink = join(deps, "app_lib.old.duplicate.rcgu.o");
      linkSync(old, oldLink);
      const dependency = file(join(deps, "libserde-0123456789abcdef.rlib"));
      const binary = file(join(root, "debug/agent-hub"));
      const incremental = file(
        join(root, "debug/incremental/session/unchanged.o"),
      );

      expect(pruneBuildCache({ targetDir: root, dryRun: true })).toEqual(
        expect.arrayContaining([old, oldLink]),
      );
      expect(existsSync(old)).toBe(true);
      pruneBuildCache({ targetDir: root });
      expect(existsSync(old)).toBe(false);
      expect(existsSync(oldLink)).toBe(false);
      for (const path of [current, dependency, binary, incremental])
        expect(existsSync(path)).toBe(true);
      expect(pruneBuildCache({ targetDir: root })).toEqual([]);
    },
  );

  it("keeps the latest application artifact per profile, mode and architecture across feature changes", () => {
    const root = fixture();
    const old = "1111111111111111",
      current = "2222222222222222",
      check = "3333333333333333",
      feature = "4444444444444444";
    for (const target of [root, join(root, "aarch64-apple-darwin")]) {
      fingerprint(target, old, 10);
      fingerprint(target, current, 20);
      fingerprint(target, check, 5, { mode: 2 });
      fingerprint(target, feature, 5, { features: '["tray"]' });
      fingerprint(target, old, 5, { profile: "release" });
      for (const hash of [old, current, check, feature])
        file(join(target, "debug/deps", `libapp_lib-${hash}.rmeta`));
      file(join(target, "release/deps", `libapp_lib-${old}.rlib`));
    }
    pruneBuildCache({ targetDir: root });
    for (const target of [root, join(root, "aarch64-apple-darwin")]) {
      expect(
        existsSync(join(target, "debug/deps", `libapp_lib-${old}.rmeta`)),
      ).toBe(false);
      expect(
        existsSync(join(target, "debug/.fingerprint", `agent-hub-${old}`)),
      ).toBe(false);
      expect(
        existsSync(join(target, "debug/deps", `libapp_lib-${feature}.rmeta`)),
      ).toBe(false);
      for (const hash of [current, check])
        expect(
          existsSync(join(target, "debug/deps", `libapp_lib-${hash}.rmeta`)),
        ).toBe(true);
      expect(
        existsSync(join(target, "release/deps", `libapp_lib-${old}.rlib`)),
      ).toBe(true);
    }
  });

  it("prunes nested Cargo outputs once a newer successful target replaces them", () => {
    const root = fixture();
    const build = join(root, "debug/build/agent-hub");
    const recent = Date.now() / 1000 + 60;
    const variants = [
      { hash: "1111111111111111", time: 10 },
      { hash: "2222222222222222", time: 20 },
      { hash: "3333333333333333", time: 30, mode: 2 },
      { hash: "4444444444444444", time: 40, failed: true },
      { hash: "5555555555555555", time: 5, outputTime: recent },
      {
        hash: "6666666666666666",
        time: 5,
        target: "run-build-script-build-script-build",
      },
    ];
    for (const {
      hash,
      time,
      mode,
      failed,
      outputTime,
      target = "lib-app_lib",
    } of variants) {
      fingerprint(root, hash, time, { nested: true, mode, target });
      const directory = join(build, hash);
      if (failed) file(join(directory, "fingerprint", target), "", time);
      file(
        join(directory, "out", "libapp_lib.a"),
        "archive",
        outputTime ?? time,
      );
      utimesSync(join(directory, "out"), time, time);
      utimesSync(directory, time, time);
    }
    const legacy = "7777777777777777";
    fingerprint(root, legacy, 5);
    const legacyArtifact = file(
      join(root, "debug/deps", `libapp_lib-${legacy}.rlib`),
    );
    const old = join(build, variants[0].hash);

    expect(pruneBuildCache({ targetDir: root, dryRun: true })).toEqual(
      expect.arrayContaining([old, legacyArtifact]),
    );
    expect(existsSync(old)).toBe(true);
    pruneBuildCache({ targetDir: root });
    expect(existsSync(old)).toBe(false);
    expect(existsSync(legacyArtifact)).toBe(false);
    for (const { hash } of variants.slice(1))
      expect(existsSync(join(build, hash, "out", "libapp_lib.a"))).toBe(true);
  });

  it("uses the successful nested archive to retire historical objects", () => {
    const root = fixture();
    const hash = "1111111111111111";
    fingerprint(root, hash, 30, { nested: true });
    const out = join(root, "debug/build/agent-hub", hash, "out");
    const currentName = "app_lib.unit1.current.rcgu.o";
    const artifact = join(out, "libapp_lib.rlib");
    archive(artifact, currentName);
    const current = file(join(out, currentName), "reused", 5);
    const old = file(join(out, "app_lib.unit1.old.rcgu.o"), "old", 20);
    const active = file(join(out, "app_lib.unit1.active.rcgu.o"), "active", 50);
    const shared = file(
      join(root, "debug/build/serde", hash, "out", currentName),
    );
    const options = { targetDir: root, before: 40000 };

    expect(pruneBuildCache({ ...options, dryRun: true })).toEqual([old]);
    expect(pruneBuildCache(options)).toEqual([old]);
    for (const path of [artifact, current, active, shared])
      expect(existsSync(path)).toBe(true);
    expect(pruneBuildCache(options)).toEqual([]);
  });

  it("uses linked objects to retain the successful nested session despite reused timestamps", () => {
    const root = fixture();
    const hash = "1111111111111111";
    const target = "test-integration-test-library_probe";
    fingerprint(root, hash, 30, { nested: true, target });
    const out = join(root, "debug/build/agent-hub", hash, "out");
    const prefix = `library_probe-${hash}`;
    const binary = file(join(out, prefix), "latest", 29);
    const current = file(
      join(out, `${prefix}.unit1.current.rcgu.o`),
      "reused",
      5,
    );
    const currentWithoutSymbols = file(
      join(out, `${prefix}.unit2.current.rcgu.o`),
      "reused",
      5,
    );
    const old = file(join(out, `${prefix}.unit1.old.rcgu.o`), "old", 20);
    const failed = file(
      join(out, `${prefix}.unit1.failed.rcgu.o`),
      "failed",
      35,
    );
    const readLinkedObjects = (path) => (path === binary ? [current] : []);

    expect(
      pruneBuildCache({ targetDir: root, readLinkedObjects: () => [] }),
    ).toEqual([]);
    expect(pruneBuildCache({ targetDir: root, readLinkedObjects })).toEqual([
      failed,
      old,
    ]);
    for (const path of [binary, current, currentWithoutSymbols])
      expect(existsSync(path)).toBe(true);
  });

  it("reclaims abandoned nested output only after a later successful build of its target", () => {
    const root = fixture();
    const build = join(root, "debug/build/agent-hub");
    const target = "lib-app_lib";
    const current = "1111111111111111";
    fingerprint(root, current, 30, { nested: true, target });
    const artifact = file(join(build, current, "out/libapp_lib.rlib"));
    const abandoned = (hash, stamp, time, mode) => {
      const unit = join(build, hash);
      const directory = join(unit, "fingerprint");
      if (mode !== undefined) {
        fingerprint(root, hash, time, { nested: true, target: stamp, mode });
        file(join(directory, stamp), "", time);
      }
      file(join(directory, "invoked.timestamp"), "invoked", time);
      file(join(directory, `output-${stamp}`), "diagnostics", time);
      const output = file(join(unit, "out/object.o"), "object", time);
      for (const path of [directory, dirname(output), unit])
        utimesSync(path, time, time);
      return unit;
    };
    const old = abandoned("2222222222222222", target, 10);
    const sameMode = abandoned("3333333333333333", target, 10, 1);
    const otherMode = abandoned("4444444444444444", target, 10, 2);
    const unmatched = abandoned("5555555555555555", "bin-agent-hub", 10);
    const recent = abandoned("6666666666666666", target, 40);
    const buildScript = abandoned(
      "7777777777777777",
      "run-build-script-build-script-build",
      10,
    );
    const modified = abandoned("8888888888888888", target, 10);
    utimesSync(join(modified, "out/object.o"), 50, 50);

    const options = { targetDir: root, before: 45000 };
    expect(pruneBuildCache({ ...options, dryRun: true })).toEqual([
      old,
      sameMode,
    ]);
    expect(existsSync(old)).toBe(true);
    expect(pruneBuildCache(options)).toEqual([old, sameMode]);
    for (const path of [
      artifact,
      otherMode,
      unmatched,
      recent,
      buildScript,
      modified,
    ])
      expect(existsSync(path)).toBe(true);
    expect(pruneBuildCache(options)).toEqual([]);
  });

  it("reclaims replaced legacy failures and their hashed output while preserving shared dependencies", () => {
    const root = fixture();
    const target = "lib-app_lib";
    const hash = "1111111111111111";
    const directory = join(root, "debug/.fingerprint", `agent-hub-${hash}`);
    file(join(directory, "invoked.timestamp"), "invoked", 10);
    file(join(directory, `output-${target}`), "diagnostics", 10);
    utimesSync(directory, 10, 10);
    const deps = join(root, "debug/deps");
    const old = file(join(deps, `app_lib-${hash}.d`), "dependency info", 12);
    const shared = file(join(deps, `libserde-${hash}.rlib`));
    const recent = file(join(deps, `libapp_lib-${hash}.rmeta`), "recent", 35);
    const options = { targetDir: root };
    expect(pruneBuildCache(options)).toEqual([]);

    fingerprint(root, "2222222222222222", 30, { target, nested: true });
    expect(pruneBuildCache(options)).toEqual(
      expect.arrayContaining([directory, old]),
    );
    for (const path of [directory, old]) expect(existsSync(path)).toBe(false);
    for (const path of [recent, shared]) expect(existsSync(path)).toBe(true);
  });

  it("keeps only the newest incremental cache per crate and preserves unrelated directories", () => {
    const root = fixture(),
      base = join(root, "debug/incremental");
    for (const [name, time] of [
      ["app_lib-old123", 10],
      ["app_lib-new456", 20],
      ["agent_hub_cli-current123", 5],
      ["build_script_build-dependency123", 5],
      ["build_script_build-local456", 20],
    ]) {
      const session = join(base, name, "s-test123-seed123-cache123");
      file(join(session, "object.o"), "object", time);
      utimesSync(session, time, time);
      utimesSync(join(base, name), time, time);
    }
    const unknown = file(join(base, "unrecognized", "keep.o"));
    pruneBuildCache({ targetDir: root });
    expect(existsSync(join(base, "app_lib-old123"))).toBe(false);
    expect(existsSync(join(base, "app_lib-new456"))).toBe(true);
    expect(existsSync(join(base, "agent_hub_cli-current123"))).toBe(true);
    expect(existsSync(join(base, "build_script_build-dependency123"))).toBe(
      true,
    );
    expect(existsSync(join(base, "build_script_build-local456"))).toBe(true);
    expect(existsSync(unknown)).toBe(true);
  });

  it("keeps the highest installer version even when an older version was rebuilt later", () => {
    const root = fixture(),
      bundle = join(root, "release/bundle/dmg");
    const current = file(
      join(bundle, "AgentHub_0.1.10_aarch64.dmg"),
      "current",
      10,
    );
    const rebuilt = file(join(bundle, "AgentHub_0.1.9_aarch64.dmg"), "old", 30);
    const signature = file(`${rebuilt}.sig`);
    pruneBuildCache({ targetDir: root });
    expect(existsSync(current)).toBe(true);
    expect(existsSync(rebuilt)).toBe(false);
    expect(existsSync(signature)).toBe(false);
  });

  it("retires old integration-test binaries using their own fingerprints", () => {
    const root = fixture(),
      old = "1111111111111111",
      current = "2222222222222222";
    const target = "test-integration-test-library_probe";
    fingerprint(root, old, 10, { target, features: '["legacy"]' });
    fingerprint(root, current, 20, { target });
    const outdated = file(join(root, "debug/deps", `library_probe-${old}`));
    const latest = file(join(root, "debug/deps", `library_probe-${current}`));
    const unrelated = file(join(root, "debug/deps", `libserde-${old}.rlib`));
    pruneBuildCache({ targetDir: root });
    expect(existsSync(outdated)).toBe(false);
    expect(existsSync(latest)).toBe(true);
    expect(existsSync(unrelated)).toBe(true);
  });

  it("keeps a running legacy test and its build files until the process exits", () => {
    const root = fixture();
    const old = "1111111111111111";
    const current = "2222222222222222";
    const target = "test-integration-test-library_probe";
    fingerprint(root, old, 10, { target });
    fingerprint(root, current, 20, { target });
    const deps = join(root, "debug/deps");
    const executable = file(join(deps, `library_probe-${old}`));
    const depInfo = file(`${executable}.d`);
    const object = file(`${executable}.unit.session.rcgu.o`);
    const marker = join(root, "debug/.fingerprint", `agent-hub-${old}`);
    const latest = file(join(deps, `library_probe-${current}`));
    const unrelated = file(join(deps, `libserde-${old}.rlib`));
    const options = {
      targetDir: root,
      activeExecutables: () => [executable],
    };

    expect(pruneBuildCache({ ...options, dryRun: true })).toEqual([]);
    expect(pruneBuildCache(options)).toEqual([]);
    for (const path of [executable, depInfo, object, marker, latest, unrelated])
      expect(existsSync(path)).toBe(true);

    utimesSync(depInfo, 30, 30);
    expect(pruneBuildCache({ targetDir: root, before: 25000 })).toEqual([]);
    expect(pruneBuildCache({ targetDir: root })).toEqual(
      expect.arrayContaining([executable, depInfo, object, marker]),
    );
    for (const path of [executable, depInfo, object, marker])
      expect(existsSync(path)).toBe(false);
    for (const path of [latest, unrelated]) expect(existsSync(path)).toBe(true);
    expect(pruneBuildCache({ targetDir: root })).toEqual([]);
  });

  it("reclaims legacy example outputs after a verified Cargo layout change", () => {
    const root = fixture();
    const profile = join(root, "debug");
    const examples = join(profile, "examples");
    const target = "example-terminal_benchmark";
    const current = "1111111111111111";
    const check = "2222222222222222";
    const build = join(profile, "build/agent-hub");
    fingerprint(root, current, 30, { target, nested: true });
    const latest = file(join(build, current, "out/terminal_benchmark"));
    const legacy = (hash, output, time = 10) => {
      const stem = `terminal_benchmark-${hash}`;
      return [
        file(join(examples, `${stem}.d`), "dep-info", time),
        ...output(stem),
      ];
    };
    const oldBuild = legacy("3333333333333333", (stem) => [
      file(join(examples, stem)),
      file(join(examples, `${stem}.unit.session.rcgu.o`)),
    ]);
    const currentExport = legacy(current, (stem) => [
      file(join(examples, stem)),
    ]);
    const metadata = (stem) => [file(join(examples, `lib${stem}.rmeta`), "")];
    const oldCheck = legacy("4444444444444444", metadata);
    const running = legacy("5555555555555555", (stem) => [
      file(join(examples, stem)),
    ]);
    const newer = legacy("6666666666666666", (stem) => [
      file(join(examples, stem), "newer", 40),
    ]);
    const unrelated = file(join(examples, "other_example-3333333333333333"));
    const published = file(join(examples, "terminal_benchmark"));
    const options = { targetDir: root, activeExecutables: () => [running[1]] };

    expect(pruneBuildCache(options)).toEqual(expect.arrayContaining(oldBuild));
    for (const path of oldBuild) expect(existsSync(path)).toBe(false);
    for (const path of [
      latest,
      published,
      unrelated,
      ...currentExport,
      ...oldCheck,
      ...running,
      ...newer,
    ])
      expect(existsSync(path)).toBe(true);

    fingerprint(root, check, 30, { target, nested: true, mode: 2 });
    const latestCheck = file(
      join(build, check, `out/libterminal_benchmark-${check}.rmeta`),
      "",
    );
    expect(pruneBuildCache(options)).toEqual(expect.arrayContaining(oldCheck));
    for (const path of oldCheck) expect(existsSync(path)).toBe(false);
    expect(existsSync(latestCheck)).toBe(true);
    expect(pruneBuildCache(options)).toEqual([]);
  });

  it("compares Core sessions within each workspace by output time despite directory changes", () => {
    const root = fixture();
    const hash = "1111111111111111";
    coreMarker(root, hash, 30);
    const metadata = file(
      join(root, "debug/deps", `libagent_hub_core-${hash}.rmeta`),
    );
    const base = join(root, "debug/incremental/agent_hub_core-one");
    const old = join(base, "s-old-seed-cache");
    const oldLock = file(join(base, "s-old-seed.lock"));
    file(join(old, "dep-graph.bin"), "old", 10);
    utimesSync(old, 40, 40);
    const current = file(
      join(base, "s-new-seed-cache/dep-graph.bin"),
      "latest",
      20,
    );
    linkSync(metadata, join(dirname(current), "metadata.rmeta"));
    const foreign = join(root, "debug/incremental/agent_hub_core-two");
    const other = file(join(foreign, "s-abc-def-cache/dep-graph.bin"));
    const otherNew = file(
      join(foreign, "s-xyz-def-cache/dep-graph.bin"),
      "new",
      25,
    );
    const otherLock = file(join(foreign, "s-abc-def.lock"));
    const unknown = file(join(base, "s-unknown-seed-cache/notes"));
    file(join(dirname(unknown), "dep-graph.bin"));
    const tied = file(join(base, "s-tied-seed-cache/dep-graph.bin"), "tie", 20);
    const options = { targetDir: root, before: 50000 };
    expect(
      pruneBuildCache({
        ...options,
        activeExecutables: changeBeforeDeletion(() =>
          file(current, "changed", 21),
        ),
      }),
    ).toEqual([]);
    expect(existsSync(old)).toBe(true);
    utimesSync(current, 20, 20);
    const sibling = join(base, "s-restored-seed-cache");
    expect(
      pruneBuildCache({
        ...options,
        activeExecutables: changeBeforeDeletion(() => {
          file(join(sibling, "dep-graph.bin"), "unverified", 25);
          utimesSync(base, 25, 25);
        }),
      }),
    ).toEqual([]);
    expect(existsSync(old)).toBe(true);
    rmSync(sibling, { recursive: true });
    const extra = join(dirname(tied), "object.o");
    expect(
      pruneBuildCache({
        ...options,
        activeExecutables: changeBeforeDeletion(() =>
          file(extra, "restored", 25),
        ),
      }),
    ).toEqual([]);
    expect(existsSync(old)).toBe(true);
    expect(pruneBuildCache(options)).toEqual([]);
    rmSync(extra);
    expect(pruneBuildCache(options)).toEqual([old, oldLock]);
    for (const path of [current, other, otherNew, otherLock, unknown, tied])
      expect(existsSync(path)).toBe(true);
    expect(pruneBuildCache(options)).toEqual([]);
  });

  it("replans when a restored output overtakes the retained session before deletion", () => {
    const root = fixture();
    const base = join(root, "debug/incremental/app_lib-cache");
    const old = join(base, "s-old-seed-cache");
    const current = join(base, "s-new-seed-cache");
    const restored = file(join(old, "object.o"), "object", 5);
    file(join(old, "dep-graph.bin"), "old", 10);
    file(join(current, "dep-graph.bin"), "new", 20);
    file(join(current, "metadata.rmeta"), "metadata", 40);
    file(join(current, "empty.o"), "", 40);
    utimesSync(old, 10, 10);
    utimesSync(current, 20, 20);
    const options = { targetDir: root, before: 50000 };
    const onDeferred = vi.fn();
    expect(
      pruneBuildCache({
        ...options,
        onDeferred,
        activeExecutables: changeBeforeDeletion(() =>
          utimesSync(restored, 30, 30),
        ),
      }),
    ).toEqual([]);
    expect(onDeferred).toHaveBeenCalledOnce();
    expect(existsSync(restored)).toBe(true);
    const graph = join(current, "dep-graph.bin");
    expect(
      pruneBuildCache({
        ...options,
        activeExecutables: changeBeforeDeletion(() => file(graph, "", 20)),
      }),
    ).toEqual([]);
    expect(existsSync(current)).toBe(true);
    file(graph, "new", 20);
    expect(pruneBuildCache(options)).toEqual([current]);
    expect(existsSync(restored)).toBe(true);
    expect(pruneBuildCache(options)).toEqual([]);
  });

  it("rechecks the replacement session even when it is in another workspace", () => {
    const root = fixture();
    const base = join(root, "debug/incremental");
    const old = file(join(base, "app_lib-old/s-old-seed-cache/object.o"));
    utimesSync(dirname(old), 10, 10);
    utimesSync(dirname(dirname(old)), 10, 10);
    const current = join(base, "app_lib-new/s-new-seed-cache");
    file(join(current, "object.o"), "new", 20);
    const onDeferred = vi.fn();
    expect(
      pruneBuildCache({
        targetDir: root,
        before: 50000,
        onDeferred,
        activeExecutables: changeBeforeDeletion(() =>
          file(join(current, "notes")),
        ),
      }),
    ).toEqual([]);
    expect(onDeferred).toHaveBeenCalledOnce();
    expect(existsSync(old)).toBe(true);
  });

  it("preserves a workspace restored with another session after planning", () => {
    const root = fixture();
    const base = join(root, "debug/incremental");
    const old = join(base, "app_lib-old");
    const restored = join(old, "s-restored-seed-cache");
    const session = (path, time) => {
      file(join(path, "object.o"), "object", time);
      utimesSync(path, time, time);
    };
    session(join(old, "s-old-seed-cache"), 10);
    session(join(base, "app_lib-new/s-new-seed-cache"), 20);
    utimesSync(old, 10, 10);
    const onDeferred = vi.fn();
    expect(
      pruneBuildCache({
        targetDir: root,
        before: 50000,
        onDeferred,
        activeExecutables: changeBeforeDeletion(() => {
          session(restored, 30);
          utimesSync(old, 30, 30);
        }),
      }),
    ).toEqual([]);
    expect(onDeferred).toHaveBeenCalledOnce();
    expect(existsSync(restored)).toBe(true);
  });

  it("keeps only the latest completed incremental session and removes abandoned working sessions", () => {
    const root = fixture(),
      base = join(root, "debug/incremental/app_lib-cache123");
    const session = (name, time) => {
      const path = join(base, name);
      file(join(path, "object.o"), "object", time);
      utimesSync(path, time, time);
      return path;
    };
    const old = session("s-old123-seed123-cache123", 10);
    const current = session("s-new123-seed456-cache456", 20);
    const abandoned = session("s-fail123-seed789-working", 30);
    const oldLock = file(join(base, "s-old123-seed123.lock"));
    const currentLock = file(join(base, "s-new123-seed456.lock"));
    pruneBuildCache({ targetDir: root });
    for (const path of [old, oldLock, abandoned])
      expect(existsSync(path)).toBe(false);
    for (const path of [current, currentLock])
      expect(existsSync(path)).toBe(true);
  });

  it("does not let a failed incremental workspace displace the latest completed cache", () => {
    const root = fixture(),
      base = join(root, "debug/incremental");
    const completed = join(base, "app_lib-valid123");
    const failed = join(base, "app_lib-failed456");
    for (const [path, name, time] of [
      [completed, "s-good123-seed123-cache123", 10],
      [failed, "s-fail123-seed456-working", 20],
    ]) {
      file(join(path, name, "object.o"), "object", time);
      utimesSync(join(path, name), time, time);
      utimesSync(path, time, time);
    }
    pruneBuildCache({ targetDir: root });
    expect(existsSync(completed)).toBe(true);
    expect(existsSync(failed)).toBe(false);
  });

  it("preserves completed incremental caches and entries without an identifiable session", () => {
    const root = fixture();
    const base = join(root, "debug/incremental");
    const empty = join(base, "app_lib-empty123");
    mkdirSync(empty, { recursive: true });
    utimesSync(empty, 40, 40);
    const unrecognized = file(
      join(base, "app_lib-unknown123", "notes"),
      "unknown",
      30,
    );
    const bogus = join(base, "app_lib-bogus123", "s-new123-seed123-cache123");
    const notes = file(join(bogus, "notes"), "unknown", 50);
    const placeholder = file(join(bogus, "dep-graph.bin"), "", 50);
    utimesSync(bogus, 50, 50);
    const older = join(base, "app_lib-old123");
    const oldSession = file(
      join(older, "s-old123-seed123-cache123", "object.o"),
    );
    const sidecar = file(join(older, "notes"), "unknown");
    const current = file(
      join(
        base,
        "app_lib-current123",
        "s-good123-seed123-cache123",
        "object.o",
      ),
      "object",
      20,
    );
    for (const [path, time] of [
      [oldSession, 10],
      [current, 20],
    ]) {
      utimesSync(dirname(path), time, time);
      utimesSync(dirname(dirname(path)), time, time);
    }
    pruneBuildCache({ targetDir: root });
    for (const path of [
      empty,
      unrecognized,
      notes,
      placeholder,
      sidecar,
      current,
    ])
      expect(existsSync(path)).toBe(true);
    expect(existsSync(oldSession)).toBe(false);
    expect(pruneBuildCache({ targetDir: root })).toEqual([]);
  });

  it.each([true, false])(
    "preserves all artifacts when a Cargo build is active before deletion (initially=%s)",
    (initially) => {
      const root = fixture();
      const old = file(
        join(root, "release/bundle/dmg/AgentHub_0.1.8_aarch64.dmg"),
      );
      file(
        join(root, "release/bundle/dmg/AgentHub_0.1.9_aarch64.dmg"),
        "new",
        20,
      );
      let checks = 0;
      expect(
        pruneBuildCache({
          targetDir: root,
          isBuildActive: () => initially || ++checks > 1,
        }),
      ).toEqual([]);
      expect(existsSync(old)).toBe(true);
    },
  );

  it("automatically retries when Cargo starts during scanning and later exits", () => {
    const root = fixture();
    const old = file(
      join(root, "release/bundle/dmg/AgentHub_0.1.8_aarch64.dmg"),
    );
    const latest = file(
      join(root, "release/bundle/dmg/AgentHub_0.1.9_aarch64.dmg"),
      "new",
      20,
    );
    let building = false;
    let scans = 0;
    const pause = vi.fn(() => {
      expect(existsSync(old)).toBe(true);
      building = false;
    });
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      expect(
        cleanupBuildCache({
          targetDir: root,
          isBuildActive: () => building,
          activeExecutables: () => {
            if (++scans === 1) building = true;
            return [];
          },
          pause,
        }),
      ).toBe(0);
      expect(pause).toHaveBeenCalledOnce();
      expect(log).toHaveBeenCalledWith(expect.stringContaining("已清理 1 项"));
      expect(existsSync(old)).toBe(false);
      expect(existsSync(latest)).toBe(true);
    } finally {
      log.mockRestore();
    }
    expect(pruneBuildCache({ targetDir: root })).toEqual([]);
  });

  it("replans when a candidate starts running between the two process checks", () => {
    const root = fixture();
    const old = file(join(root, "release/bundle/macos/AgentHub.app/bin/app"));
    const activeBundle = join(root, "release/bundle/macos/AgentHub.app");
    utimesSync(dirname(old), 10, 10);
    utimesSync(activeBundle, 10, 10);
    const currentBundle = join(root, "release/bundle/other/AgentHub.app");
    file(join(currentBundle, "bin/app"), "new", 20);
    utimesSync(currentBundle, 20, 20);
    let snapshots = 0;
    const pause = vi.fn(() => expect(existsSync(old)).toBe(true));
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      expect(
        cleanupBuildCache({
          targetDir: root,
          isBuildActive: () => false,
          activeExecutables: () => (++snapshots > 1 ? [old] : []),
          pause,
        }),
      ).toBe(0);
      expect(pause).toHaveBeenCalledOnce();
      expect(existsSync(old)).toBe(true);
      expect(log).toHaveBeenCalledWith(expect.stringContaining("已清理 0 项"));
    } finally {
      log.mockRestore();
    }
  });

  it("keeps the older successful unit if its replacement fails during the scan", () => {
    const root = fixture();
    const old = "1111111111111111";
    const newer = "2222222222222222";
    for (const [hash, time] of [
      [old, 10],
      [newer, 20],
    ]) {
      fingerprint(root, hash, time, { nested: true });
      const unit = join(root, "debug/build/agent-hub", hash);
      file(join(unit, "out/libapp_lib.a"));
      utimesSync(join(unit, "out"), time, time);
      utimesSync(unit, time, time);
    }
    const units = join(root, "debug/build/agent-hub");
    const latest = join(units, newer, "fingerprint/lib-app_lib");
    const onDeferred = vi.fn();
    expect(
      pruneBuildCache({
        targetDir: root,
        onDeferred,
        activeExecutables: changeBeforeDeletion(() => file(latest, "", 30)),
      }),
    ).toEqual([]);
    expect(onDeferred).toHaveBeenCalledOnce();
    expect(existsSync(join(units, old))).toBe(true);
  });

  it("rescans post-build files with a new cutoff after the initial protected pass", () => {
    const root = fixture();
    const old = file(
      join(root, "release/bundle/dmg/AgentHub_0.1.8_aarch64.dmg"),
    );
    const latest = file(
      join(root, "release/bundle/dmg/AgentHub_0.1.9_aarch64.dmg"),
      "new",
      20,
    );
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      expect(
        cleanupBuildCache({
          targetDir: root,
          before: 5000,
          isBuildActive: () => false,
          activeExecutables: () => [],
        }),
      ).toBe(0);
      expect(existsSync(old)).toBe(false);
      expect(existsSync(latest)).toBe(true);
    } finally {
      log.mockRestore();
    }
  });

  it("keeps a busy timeout incomplete and runs previews without waiting", () => {
    const root = fixture();
    const old = file(
      join(root, "release/bundle/dmg/AgentHub_0.1.8_aarch64.dmg"),
    );
    file(
      join(root, "release/bundle/dmg/AgentHub_0.1.9_aarch64.dmg"),
      "new",
      20,
    );
    const pause = vi.fn();
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const options = {
      targetDir: root,
      isBuildActive: () => true,
      activeExecutables: () => [],
      retryTimeoutMs: 0,
      pause,
    };
    try {
      expect(cleanupBuildCache(options)).toBe(1);
      expect(error).toHaveBeenCalledWith(expect.stringContaining("等待超时"));
      expect(cleanupBuildCache({ ...options, dryRun: true })).toBe(0);
      expect(log).toHaveBeenCalledWith(expect.stringContaining("可清理 1 项"));
      expect(existsSync(old)).toBe(true);
      expect(pause).not.toHaveBeenCalled();
    } finally {
      error.mockRestore();
      log.mockRestore();
    }
  });

  it("removes old installers and their signatures without mixing architectures or formats", () => {
    const root = fixture(),
      bundle = join(root, "release/bundle/dmg");
    const old = file(join(bundle, "AgentHub_0.1.8_aarch64.dmg"));
    const signature = file(`${old}.sig`);
    const current = file(
      join(bundle, "AgentHub_0.1.9_aarch64.dmg"),
      "latest",
      20,
    );
    const otherArch = file(join(bundle, "AgentHub_0.1.8_x64.dmg"));
    const otherFormat = file(join(bundle, "AgentHub_0.1.8_aarch64.msi"));
    pruneBuildCache({ targetDir: root });
    expect(existsSync(old)).toBe(false);
    expect(existsSync(signature)).toBe(false);
    for (const path of [current, otherArch, otherFormat])
      expect(existsSync(path)).toBe(true);
  });

  it("defers an old installer while its signature is newer than the cutoff", () => {
    const root = fixture();
    const bundle = join(root, "release/bundle/dmg");
    const old = file(join(bundle, "AgentHub_0.1.8_aarch64.dmg"), "old", 10);
    const signature = file(`${old}.sig`, "signature", 30);
    file(join(bundle, "AgentHub_0.1.9_aarch64.dmg"), "new", 20);
    const options = { targetDir: root };
    expect(pruneBuildCache({ ...options, before: 25_000 })).toEqual([]);
    expect(existsSync(old)).toBe(true);
    expect(existsSync(signature)).toBe(true);
    expect(pruneBuildCache(options)).toEqual([old, signature]);
    expect(pruneBuildCache(options)).toEqual([]);
  });

  it("reclaims superseded product configurations after their desktop profile is rebuilt", () => {
    const root = join(fixture(), "target-products");
    const previous = join(root, "personal-111111111111");
    const current = join(root, "personal-222222222222");
    const otherProduct = join(root, "agent-flow-333333333333");
    const unknown = join(root, "personal-444444444444");
    for (const target of [previous, current, otherProduct]) {
      file(join(target, "CACHEDIR.TAG"));
    }
    const cli = file(join(current, "debug/agent-hub-cli"));
    const oldInstaller = file(
      join(previous, "debug/bundle/dmg/AgentHub_0.1.8_aarch64.dmg"),
    );
    const oldSignature = file(`${oldInstaller}.sig`);
    const oldCache = file(join(previous, "debug/deps/library.rlib"));
    const installer = file(
      join(current, "debug/bundle/dmg/AgentHub_0.1.9_aarch64.dmg"),
    );
    const release = file(join(previous, "release/agent-hub"));
    const cross = file(join(previous, "aarch64-apple-darwin/debug/agent-hub"));
    const foreignCache = file(join(otherProduct, "debug/agent-hub"));
    const unknownCache = file(join(unknown, "debug/agent-hub"));
    const options = { targetDir: current, productId: "personal" };

    pruneBuildCache(options);
    expect(existsSync(oldCache)).toBe(true);
    const desktop = file(join(current, "debug/agent-hub"));
    const before = Date.now() + 1000;
    expect(pruneBuildCache({ ...options, before, dryRun: true })).toContain(
      join(previous, "debug"),
    );
    expect(existsSync(oldCache)).toBe(true);
    pruneBuildCache({ ...options, before });
    for (const path of [oldCache, oldInstaller, oldSignature])
      expect(existsSync(path)).toBe(false);
    for (const path of [
      cli,
      desktop,
      installer,
      release,
      cross,
      foreignCache,
      unknownCache,
    ])
      expect(existsSync(path)).toBe(true);
  });

  it("keeps a running desktop bundle and its product profile until it exits", () => {
    const root = join(fixture(), "target-products");
    const previous = join(root, "personal-111111111111");
    const current = join(root, "personal-222222222222");
    file(join(previous, "CACHEDIR.TAG"));
    file(join(current, "debug/agent-hub"));
    const app = "debug/bundle/macos/AgentHub.app";
    const executable = "Contents/MacOS/agent-hub";
    const running = file(join(previous, app, executable));
    file(join(current, app, executable));
    utimesSync(join(previous, app), 10, 10);
    utimesSync(join(current, app), 20, 20);
    const options = {
      targetDir: current,
      productId: "personal",
      before: Date.now() + 1000,
    };

    expect(
      pruneBuildCache({ ...options, activeExecutables: () => [running] }),
    ).toEqual([]);
    expect(existsSync(running)).toBe(true);
    pruneBuildCache(options);
    expect(existsSync(running)).toBe(false);
  });

  it("preserves a unique or higher-version installer across product configurations", () => {
    const root = join(fixture(), "target-products");
    const previous = join(root, "personal-111111111111");
    const current = join(root, "personal-222222222222");
    file(join(previous, "CACHEDIR.TAG"));
    file(join(current, "release/agent-hub"));
    const higher = file(
      join(previous, "release/bundle/dmg/AgentHub_0.1.10_aarch64.dmg"),
    );
    const unique = file(
      join(previous, "release/bundle/dmg/AgentHub_0.1.8_x64.dmg"),
    );
    const rebuilt = file(
      join(current, "release/bundle/dmg/AgentHub_0.1.9_aarch64.dmg"),
    );
    pruneBuildCache({ targetDir: current, productId: "personal" });
    expect(existsSync(higher)).toBe(true);
    expect(existsSync(unique)).toBe(true);
    expect(existsSync(rebuilt)).toBe(false);
  });

  it("keeps one release installer version per product across architectures and formats", () => {
    const root = fixture();
    const old = file(
      join(root, "x86_64-apple-darwin/release/bundle/AgentHub_0.1.8_x64.dmg"),
    );
    const signature = file(`${old}.sig`);
    const latest = file(
      join(
        root,
        "aarch64-apple-darwin/release/bundle/AgentHub_0.1.9_arm64.dmg",
      ),
    );
    const sameVersion = file(
      join(root, "release/bundle/AgentHub_0.1.9_x64.msi"),
    );
    const otherProduct = file(join(root, "release/bundle/Other_0.1.8_x64.msi"));
    const debug = file(join(root, "debug/bundle/AgentHub_0.1.10_x64.dmg"));
    const options = { targetDir: root, latestReleaseOnly: true };
    expect(pruneBuildCache({ ...options, dryRun: true })).toEqual([
      old,
      signature,
    ]);
    expect(existsSync(old)).toBe(true);
    pruneBuildCache(options);
    expect(existsSync(old)).toBe(false);
    expect(existsSync(signature)).toBe(false);
    for (const path of [latest, sameVersion, otherProduct, debug])
      expect(existsSync(path)).toBe(true);
  });

  it("leaves objects alone if the current archive is missing and aborts on a corrupt archive", () => {
    const root = fixture(),
      deps = join(root, "debug/deps");
    const object = file(join(deps, "app_lib.old.session.rcgu.o"));
    expect(pruneBuildCache({ targetDir: root })).toEqual([]);
    file(join(deps, "libapp_lib.rlib"), "broken");
    expect(() => pruneBuildCache({ targetDir: root })).toThrow();
    expect(existsSync(object)).toBe(true);
  });

  it("preserves hyphenated architecture and format suffixes in installer groups", () => {
    const root = fixture(),
      bundle = join(root, "release/bundle/installers");
    const old = file(join(bundle, "AgentHub-0.1.8-x64.msi"));
    const current = file(join(bundle, "AgentHub-0.1.9-x64.msi"), "latest", 20);
    const otherArch = file(join(bundle, "AgentHub-0.1.8-arm64.msi"));
    const otherFormat = file(join(bundle, "AgentHub-0.1.8-x64.exe"));
    pruneBuildCache({ targetDir: root });
    expect(existsSync(old)).toBe(false);
    for (const path of [current, otherArch, otherFormat])
      expect(existsSync(path)).toBe(true);
  });

  it("retains only the latest incremental test-object session for an unchanged artifact hash", () => {
    const root = fixture(),
      deps = join(root, "debug/deps");
    const prefix = "app_lib-1111111111111111";
    const old = file(
      join(deps, `${prefix}.unit1.oldsession.rcgu.o`),
      "old",
      10,
    );
    const current = file(
      join(deps, `${prefix}.unit1.newsession.rcgu.o`),
      "latest",
      20,
    );
    const unchanged = file(
      join(deps, `${prefix}.unit2.newsession.rcgu.o`),
      "reused",
      5,
    );
    const nonincremental = file(
      join(deps, `${prefix}.app_lib.codegen-cgu.0.rcgu.o`),
      "codegen",
      5,
    );
    pruneBuildCache({ targetDir: root });
    expect(existsSync(old)).toBe(false);
    for (const path of [current, unchanged, nonincremental])
      expect(existsSync(path)).toBe(true);
  });

  it("preserves artifacts updated after the invoking build started", () => {
    const root = fixture(),
      deps = join(root, "debug/deps");
    archive(join(deps, "libapp_lib.rlib"), "app_lib.current.latest.rcgu.o");
    const old = file(join(deps, "app_lib.old.session.rcgu.o"), "old", 10);
    const newer = file(
      join(deps, "app_lib.other.session.rcgu.o"),
      "active",
      30,
    );
    pruneBuildCache({ targetDir: root, before: 20000 });
    expect(existsSync(old)).toBe(false);
    expect(existsSync(newer)).toBe(true);
  });

  it("does not follow symlinks into target, profile, nested build or deps directories", () => {
    const root = fixture(),
      external = fixture();
    const old = file(
      join(external, "release/bundle/dmg/AgentHub_0.1.8_aarch64.dmg"),
    );
    file(
      join(external, "release/bundle/dmg/AgentHub_0.1.9_aarch64.dmg"),
      "latest",
      20,
    );
    const kind = process.platform === "win32" ? "junction" : "dir";
    const oldHash = "1111111111111111";
    fingerprint(external, oldHash, 10, { nested: true });
    fingerprint(external, "2222222222222222", 20, { nested: true });
    const oldOutput = file(
      join(external, "debug/build/agent-hub", oldHash, "out/object.o"),
    );
    mkdirSync(join(root, "debug"));
    file(join(external, "debug/deps/libapp_lib.rlib"), "unreadable archive");
    symlinkSync(join(external, "debug/build"), join(root, "debug/build"), kind);
    symlinkSync(join(external, "debug/deps"), join(root, "debug/deps"), kind);
    symlinkSync(external, join(root, "target"), kind);
    expect(pruneBuildCache({ targetDir: join(root, "target") })).toEqual([]);
    symlinkSync(join(external, "release"), join(root, "release"), kind);
    symlinkSync(external, join(root, "other-target"), kind);
    pruneBuildCache({ targetDir: root });
    expect(existsSync(old)).toBe(true);
    expect(existsSync(oldOutput)).toBe(true);
  });

  it("resolves custom Cargo target directories relative to the repository", () => {
    const root = fixture();
    expect(cargoTargetDir(root, { CARGO_TARGET_DIR: "cache" })).toBe(
      join(root, "cache"),
    );
  });
});
