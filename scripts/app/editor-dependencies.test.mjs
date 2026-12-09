import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { expect, it } from "vitest";
import { optimizeDeps, resolveConfig } from "vite";

it("prebundles editor core and lazy languages with compatible extension identities", async () => {
  const cacheDir = mkdtempSync(join(tmpdir(), "agenthub-editor-deps-"));
  try {
    const config = await resolveConfig(
      {
        cacheDir,
        logLevel: "silent",
        // A generated product entry may hide lazy imports from the initial scan.
        optimizeDeps: { entries: [], noDiscovery: true },
      },
      "serve",
    );
    const metadata = await optimizeDeps(config);
    for (const dependency of [
      "@codemirror/lang-python",
      "@codemirror/lang-json",
      "@codemirror/legacy-modes/mode/clike",
      "@codemirror/state",
      "@codemirror/view",
      "@codemirror/language",
      "@codemirror/commands",
      "@codemirror/search",
      "@lezer/highlight",
    ]) {
      expect(metadata.optimized[dependency], dependency).toBeDefined();
    }
    // Native ESM imports exercise the generated chunks, independently of Vitest's resolver.
    execFileSync(process.execPath, [
      "--input-type=module",
      "-e",
      `import assert from "node:assert/strict";
       import { pathToFileURL } from "node:url";
       const [state, language, python, javascript] = await Promise.all(
         process.argv.slice(1).map(path => import(pathToFileURL(path).href)));
       for (const support of [python.python(), javascript.javascript({typescript: true})]) {
         const editor = state.EditorState.create({doc: "", extensions: support});
         assert.equal(editor.facet(language.language), support.language);
       }`,
      ...[
        "@codemirror/state",
        "@codemirror/language",
        "@codemirror/lang-python",
        "@codemirror/lang-javascript",
      ].map((dependency) => metadata.optimized[dependency].file),
    ]);
  } finally {
    rmSync(cacheDir, { recursive: true, force: true });
  }
}, 30_000);

it("isolates dependency caches for concurrent development servers and preserves explicit caches", async () => {
  const first = await resolveConfig(
    { logLevel: "silent", server: { port: 4187 } },
    "serve",
  );
  const second = await resolveConfig(
    { logLevel: "silent", server: { port: 4191 } },
    "serve",
  );
  expect(first.cacheDir).not.toBe(second.cacheDir);
  const explicit = await resolveConfig(
    { logLevel: "silent", cacheDir: first.cacheDir, server: { port: 4191 } },
    "serve",
  );
  expect(explicit.cacheDir).toBe(first.cacheDir);
});

it("scans the app entry when prototype exports and Tauri assets share the checkout", async () => {
  const root = mkdtempSync(join(tmpdir(), "agenthub-deps-scan-"));
  const configFile = fileURLToPath(
    new URL("../../vite.config.ts", import.meta.url),
  );
  try {
    symlinkSync(
      join(dirname(configFile), "node_modules"),
      join(root, "node_modules"),
      "junction",
    );
    writeFileSync(
      join(root, "index.html"),
      '<script type="module">import "clsx";</script>',
    );
    for (const directory of [
      "docs/prototypes/dist/preview",
      "src-tauri/target/debug/build/agent-hub/out/tauri-codegen-assets",
    ]) {
      const artifact = join(root, directory);
      mkdirSync(artifact, { recursive: true });
      writeFileSync(
        join(artifact, "index.html"),
        '<script type="module">const broken = [1;</script>',
      );
    }
    const config = await resolveConfig(
      {
        root,
        configFile,
        cacheDir: join(root, ".vite"),
        logLevel: "silent",
        build: { outDir: join(root, "product-dist") },
      },
      "serve",
    );
    const result = await optimizeDeps(config);
    expect(result.optimized.clsx).toBeDefined();
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 30_000);
