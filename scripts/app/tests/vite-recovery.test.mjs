import {
  realpathSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "vite";
import { expect, it, vi } from "vitest";
import { dependencyRecovery } from "../vite-recovery.ts";

// Run with vitest run scripts/app/tests/vite-recovery.test.mjs.
// Only the disposable local server gets stale URLs, never the desktop instance.
it("recovers a stale dependency once without restarting on ordinary requests or looping", async () => {
  const root = mkdtempSync(
    join(realpathSync(tmpdir()), "agenthub-vite-recovery-"),
  );
  const dep = join(root, "node_modules", "example");
  mkdirSync(dep, { recursive: true });
  writeFileSync(
    join(dep, "package.json"),
    '{"name":"example","main":"index.js"}',
  );
  writeFileSync(join(dep, "index.js"), "module.exports = 42");
  writeFileSync(
    join(root, "main.ts"),
    'import value from "example"; console.log(value)',
  );
  const started = vi.fn();
  const server = await createServer({
    configFile: false,
    root,
    logLevel: "silent",
    server: { host: "127.0.0.1", port: 0 },
    optimizeDeps: { include: ["example"], noDiscovery: true },
    plugins: [
      dependencyRecovery(),
      {
        name: "count-starts",
        configureServer(instance) {
          instance.httpServer.once("listening", started);
          instance.middlewares.use("/deps/api", (_, res) =>
            res.writeHead(504, "Gateway Timeout").end(),
          );
        },
      },
    ],
  });
  try {
    await server.listen();
    const get = (path) =>
      fetch(new URL(path, server.resolvedUrls.local[0]), {
        headers: { connection: "close" },
      });
    const dependency = async () =>
      (await (await get("/main.ts")).text()).match(
        /"([^"]*example\.js\?v=[\w-]+)"/,
      )[1];
    const url = await dependency();
    expect((await get(url)).status).toBe(200);
    expect((await get("/deps/api")).status).toBe(504);
    expect(started).toHaveBeenCalledTimes(1);
    const stale = url.replace(/v=.*/, "v=deadbeef");
    expect((await get(stale)).statusText).toBe("Outdated Optimize Dep");
    await vi.waitFor(() => expect(started).toHaveBeenCalledTimes(2), {
      timeout: 5000,
    });
    expect((await get(await dependency())).status).toBe(200);
    expect((await get(stale)).status).toBe(504);
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(started).toHaveBeenCalledTimes(2);
  } finally {
    await server.close();
    rmSync(root, { recursive: true, force: true });
  }
}, 15000);
