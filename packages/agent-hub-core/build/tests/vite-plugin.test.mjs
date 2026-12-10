import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { build, createServer } from "vite";
import { EventEmitter } from "node:events";
import { afterEach, expect, it, vi } from "vitest";
import { loadProduct, prepareProduct } from "../config.mjs";
import { productViteConfig } from "../vite-plugin.mjs";

const directories = [];
afterEach(() => {
  vi.unstubAllEnvs();
  for (const directory of directories.splice(0))
    rmSync(directory, { recursive: true, force: true });
});
function fixture() {
  const root = realpathSync(
    mkdtempSync(join(tmpdir(), "agenthub-feature-vite-")),
  );
  directories.push(root);
  const path = join(root, "product.json");
  writeFileSync(
    path,
    JSON.stringify({
      id: "vite-feature-fixture",
      features: [],
      sidebar: {
        primary: ["projects"],
        bottom: ["settings"],
        defaultPanel: "projects",
      },
    }),
  );
  vi.stubEnv("AGENT_HUB_PRODUCT_CONFIG", path);
  directories.push(loadProduct(path).generatedDir);
  return { root, path };
}

it.each([
  "docs/prototypes",
  "tests/fixtures",
  "tests/browser",
  "src/test",
  "src/tests",
  "src/components/example/tests",
])(
  "rejects product chunks that load %s through a lazy alias",
  async (directory) => {
    const { root } = fixture();
    vi.stubEnv("AGENT_HUB_PRODUCT_HASH", "development");
    vi.stubEnv("AGENT_HUB_PRODUCT_TS", join(root, "generated/product.ts"));
    mkdirSync(join(root, directory), { recursive: true });
    const modulePath = join(root, directory, "demo.js");
    writeFileSync(modulePath, 'export default "demo";\n');
    writeFileSync(
      join(root, "index.html"),
      '<script type="module">import("@probe").then(({ default: demo }) => console.log(demo));</script>',
    );
    const { plugins } = productViteConfig(root);
    await expect(
      build({
        root,
        plugins,
        configFile: false,
        logLevel: "silent",
        resolve: { alias: { "@probe": modulePath } },
        build: { write: false },
      }),
    ).rejects.toThrow(
      `Non-production module entered the product bundle: ${directory}/demo.js`,
    );
  },
);

it("publishes layout edits without a reload and retains the last valid preview", () => {
  const { root, path } = fixture();
  const plugin = productViteConfig(root).plugins[0];
  const watcher = Object.assign(new EventEmitter(), { add: vi.fn() });
  const ws = { on: vi.fn(), send: vi.fn() };
  plugin.configureServer({
    watcher,
    ws,
    config: { logger: { warn: vi.fn() } },
  });
  const manifest = JSON.parse(readFileSync(path, "utf8"));
  expect(watcher.add).toHaveBeenCalledWith(path);
  expect(plugin.handleHotUpdate({ file: path })).toEqual([]);
  writeFileSync(
    path,
    JSON.stringify({ ...manifest, layout: { sidebarWidth: 360 } }),
  );
  watcher.emit("change", path);
  expect(ws.send).toHaveBeenLastCalledWith(
    "agent-hub:workbench",
    expect.objectContaining({
      layout: expect.objectContaining({ sidebarWidth: 360 }),
    }),
  );
  writeFileSync(
    path,
    JSON.stringify({ ...manifest, layout: { sidebarWidth: -1 } }),
  );
  watcher.emit("change", path);
  expect(ws.send).toHaveBeenLastCalledWith(
    "agent-hub:workbench-error",
    expect.stringMatching(/sidebar width/),
  );
  const client = { send: vi.fn() };
  ws.on.mock.calls[0][1](undefined, client);
  expect(client.send).toHaveBeenCalledWith(
    "agent-hub:workbench",
    expect.objectContaining({
      layout: expect.objectContaining({ sidebarWidth: 360 }),
    }),
  );
  writeFileSync(
    path,
    JSON.stringify({ ...manifest, productName: "Different" }),
  );
  watcher.emit("change", path);
  expect(ws.send).toHaveBeenLastCalledWith(
    "agent-hub:workbench-error",
    expect.stringMatching(/Restart/),
  );
});

it("uses the product icons for both the title bar and favicon in dev and builds", () => {
  const { root, path } = fixture();
  const { iconDir } = loadProduct("agent-flow");
  writeFileSync(
    path,
    JSON.stringify({ ...JSON.parse(readFileSync(path, "utf8")), iconDir }),
  );
  const selection = loadProduct(path);
  directories.push(selection.generatedDir + "-development");
  const output = join(root, "dist");
  mkdirSync(join(output, "icons"), { recursive: true });
  vi.stubEnv("AGENT_HUB_PRODUCT_OUTPUT_DIR", output);
  const plugin = productViteConfig(root).plugins[0];
  const use = vi.fn();
  plugin.configureServer({
    watcher: Object.assign(new EventEmitter(), { add: vi.fn() }),
    ws: { on: vi.fn() },
    middlewares: { use },
  });
  plugin.writeBundle();
  for (const [url, source] of [
    ["/icons/app-mark.svg", "app-icon.svg"],
    ["/icons/32x32.png", "32x32.png"],
  ]) {
    const expected = readFileSync(join(iconDir, source));
    const response = { setHeader: vi.fn(), end: vi.fn() };
    use.mock.calls[0][0]({ url: url + "?preview" }, response, vi.fn());
    expect(response.end.mock.calls[0][0].equals(expected)).toBe(true);
    expect(readFileSync(join(output, url)).equals(expected)).toBe(true);
  }
});

it("keeps lazy feature modules on the same application context as the workbench", async () => {
  const { root } = fixture();
  vi.stubEnv("AGENT_HUB_PRODUCT_HASH", "development");
  vi.stubEnv("AGENT_HUB_PRODUCT_TS", join(root, "generated/product.ts"));
  const product = productViteConfig(root);
  for (const alias of ["@app/features", "@app/platforms", "@app/product"])
    expect(dirname(product.resolve.alias[alias])).toBe(join(root, "generated"));
  mkdirSync(join(root, "src"));
  mkdirSync(join(root, "node_modules/.cache"), { recursive: true });
  writeFileSync(join(root, "package.json"), '{"type":"module"}');
  writeFileSync(join(root, "src/context.js"), "export const context = {};\n");
  writeFileSync(
    join(root, "src/Herdr.js"),
    'export { context } from "./context.js";\n',
  );
  writeFileSync(
    join(root, "src/main.js"),
    'import { context } from "./context.js"; import { load } from "@app/features"; export const check = async () => context === (await load()).context;\n',
  );
  writeFileSync(
    join(root, "node_modules/.cache/features.js"),
    'export const load = () => import("../../src/Herdr.js");\n',
  );
  const server = await createServer({
    root,
    configFile: false,
    logLevel: "silent",
    cacheDir: join(root, "cache"),
    resolve: {
      alias: { "@app/features": join(root, "node_modules/.cache/features.js") },
    },
    optimizeDeps: {
      ...product.optimizeDeps,
      entries: [join(root, "src/main.js")],
    },
    server: { host: "127.0.0.1", port: 0 },
  });
  try {
    await server.listen();
    const main = await server.transformRequest("/src/main.js");
    expect(main.code).toContain("/node_modules/.cache/features.js");
    expect(main.code).not.toMatch(/\/deps\/@app_features/);
    const entry = await server.transformRequest(
      "/node_modules/.cache/features.js",
    );
    expect(entry.code).toContain("/src/Herdr.js");
    const feature = await server.transformRequest("/src/Herdr.js");
    expect(main.code).toContain("/src/context.js");
    expect(feature.code).toContain("/src/context.js");
  } finally {
    await server.close();
  }
});

it("does not overwrite compiled product metadata when a standalone dev server starts", () => {
  const { root, path } = fixture();
  const compiled = loadProduct(path);
  directories.push(compiled.generatedDir);
  prepareProduct(compiled);
  const original = readFileSync(
    join(compiled.generatedDir, "product.ts"),
    "utf8",
  );
  vi.stubEnv("AGENT_HUB_PRODUCT_HASH", "");
  vi.stubEnv("AGENT_HUB_PRODUCT_TS", "");
  const development = productViteConfig(root);
  const developmentFile = development.resolve.alias["@app/product"];
  if (dirname(developmentFile) !== compiled.generatedDir)
    directories.push(dirname(developmentFile));
  expect(readFileSync(join(compiled.generatedDir, "product.ts"), "utf8")).toBe(
    original,
  );
  expect(developmentFile).not.toBe(join(compiled.generatedDir, "product.ts"));
});

it("changes the product module URL when a desktop rebuild changes its version", async () => {
  const { root } = fixture();
  vi.stubEnv("AGENT_HUB_PRODUCT_HASH", "development");
  vi.stubEnv(
    "AGENT_HUB_PRODUCT_TS",
    join(root, "node_modules/.cache/product.ts"),
  );
  writeFileSync(
    join(root, "main.js"),
    'export { productConfig } from "@app/product";\n',
  );

  async function readProductModule(version) {
    vi.stubEnv("AGENT_HUB_PRODUCT_VERSION", version);
    const server = await createServer({
      ...productViteConfig(root),
      root,
      configFile: false,
      logLevel: "silent",
      server: { host: "127.0.0.1", port: 0 },
    });
    try {
      await server.listen();
      const entry = await server.transformRequest("/main.js");
      const url = entry.code.match(/from "([^"]*\/product\.ts[^"]*)"/)?.[1];
      expect(url).toBeDefined();
      const identityUrl = new URL(
        url,
        `http://127.0.0.1:${server.httpServer.address().port}`,
      );
      const response = await fetch(identityUrl);
      expect(response.ok).toBe(true);
      identityUrl.searchParams.delete("v");
      return {
        url: identityUrl.pathname + identityUrl.search,
        code: await response.text(),
        cacheControl: response.headers.get("cache-control"),
      };
    } finally {
      await server.close();
    }
  }

  const before = await readProductModule("0.1.15");
  const after = await readProductModule("0.1.17");
  expect(after.url).not.toBe(before.url);
  expect(before.code).toContain('"version": "0.1.15"');
  expect(after.code).toContain('"version": "0.1.17"');
  expect(after.cacheControl).toBe("no-cache");
});
