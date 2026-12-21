import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer, resolveConfig } from "vite";
import { expect, it } from "vitest";
import { helpContentPlugin } from "../vite-plugin.mjs";

it("generates offline help on server start but leaves it untouched during dependency probes", async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "agenthub-vite-help-")));
  mkdirSync(join(root, "docs/help/zh"), { recursive: true });
  mkdirSync(join(root, "public/icons"), { recursive: true });
  writeFileSync(join(root, "public/icons/app-mark.svg"), "<svg/>");
  mkdirSync(join(root, "src"));
  writeFileSync(join(root, "VERSION"), "0.1.4\n");
  writeFileSync(join(root, "CHANGELOG.md"), "# 更新日志\n\n## [Unreleased]\n");
  writeFileSync(
    join(root, "package.json"),
    JSON.stringify({
      type: "module",
      homepage: "https://example.invalid/agent-hub/",
    }),
  );
  writeFileSync(
    join(root, "docs/help/navigation.yml"),
    "categories:\n  - id: start\n    articles: [first]\nfeatured: [first]\n",
  );
  writeFileSync(
    join(root, "docs/help/zh/first.md"),
    "---\nid: first\ntitle: First guide\ndescription: Getting started.\nsince: '0.1.4'\n---\n# First guide\n\nRead offline.\n",
  );
  writeFileSync(
    join(root, "src/entry.ts"),
    'import catalog from "./generated/help/catalog"; export default catalog;\n',
  );
  const config = {
    root,
    configFile: false,
    logLevel: "silent",
    plugins: [helpContentPlugin(root)],
    server: { host: "127.0.0.1", port: 0, fs: { allow: [root] } },
    optimizeDeps: { noDiscovery: true, include: [] },
  };
  let server;
  try {
    // Dependency probes can resolve the config while another worker serves the app.
    await resolveConfig(config, "serve");
    expect(existsSync(join(root, "src/generated/help/catalog.ts"))).toBe(false);
    server = await createServer(config);
    await server.listen();
    await expect(
      server.transformRequest("/src/entry.ts"),
    ).resolves.toMatchObject({
      code: expect.stringContaining("generated/help/catalog"),
    });
    expect(
      readFileSync(join(root, "src/generated/help/catalog.ts"), "utf8"),
    ).toContain("Read offline.");
  } finally {
    await server?.close();
    rmSync(root, { recursive: true, force: true });
  }
});
