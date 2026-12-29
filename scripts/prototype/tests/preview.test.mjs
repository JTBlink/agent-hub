import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import postcss from "postcss";
import tailwindcss from "tailwindcss";
import http from "node:http";
import { execFileSync, spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { JSDOM } from "jsdom";
import { it, onTestFinished } from "vitest";
import { createServer } from "vite";

const rootUrl = new URL("../../../", import.meta.url);
const root = realpathSync(fileURLToPath(rootUrl));

it("serves migrated prototype entries through legacy URLs instead of the application shell", async () => {
  const server = await createServer({
    root,
    server: { middlewareMode: true, hmr: false, preTransformRequests: false },
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  const listener = http.createServer(server.middlewares);
  try {
    await new Promise((resolve) => listener.listen(0, "127.0.0.1", resolve));
    const origin = `http://127.0.0.1:${listener.address().port}`;
    const catalog = JSON.parse(
      readFileSync(new URL("docs/prototypes/catalog.json", rootUrl), "utf8"),
    );
    const entries = [
      {
        path: "/docs/prototypes/",
        aliases: ["/prototypes", "/prototypes/", "/prototypes/index.html"],
      },
      ...catalog,
    ];
    for (const entry of entries) {
      for (const alias of entry.aliases ?? []) {
        const query = "?variant=B&theme=light";
        const response = await fetch(origin + alias + query, {
          redirect: "manual",
        });
        assert.equal(response.status, 302, alias);
        assert.equal(
          response.headers.get("location"),
          entry.path + query,
          alias,
        );
        const page = await fetch(
          new URL(response.headers.get("location"), origin),
        );
        assert.equal(page.status, 200, entry.path);
        const html = await page.text();
        assert.ok(!html.includes('src="/src/main.tsx"'), alias);
        assert.match(html, /<script[^>]+type="module"/, alias);
      }
    }
  } finally {
    await new Promise((resolve, reject) =>
      listener.close((error) => (error ? reject(error) : resolve())),
    );
    await server.close();
  }
}, 15000);

// Trap system openers in the child process, even if the launcher ignores their exit code.
function silentPreviewEnv() {
  const bin = mkdtempSync(join(tmpdir(), "prototype-open-"));
  const log = join(bin, "opened");
  onTestFinished(() => {
    const opened = existsSync(log);
    rmSync(bin, { recursive: true, force: true });
    assert.ok(!opened, "--no-open invoked a system browser");
  });
  for (const name of ["open", "xdg-open"]) {
    writeFileSync(
      join(bin, name),
      '#!/bin/sh\necho "$1" >> "$PREVIEW_OPEN_LOG"\n',
      { mode: 0o755 },
    );
  }
  // Vite opens the browser itself on a fresh server. Capture its arguments without starting it.
  writeFileSync(
    join(bin, "node"),
    `#!/bin/sh
case "$1" in
  */vite/bin/vite.js) printf '%s\\n' "$@" > "$PREVIEW_VITE_ARGS" ;;
  *) exec "$PREVIEW_NODE" "$@" ;;
esac
`,
    { mode: 0o755 },
  );
  return {
    ...process.env,
    PREVIEW_VITE_ARGS: join(bin, "vite-args"),
    PREVIEW_NODE: process.execPath,
    PATH: bin + delimiter + process.env.PATH,
    PREVIEW_OPEN_LOG: log,
  };
}

const launch = (port, env) =>
  new Promise((resolve, reject) => {
    const child = spawn(
      "bash",
      ["./prototype.sh", "preview", "--port", String(port), "--no-open"],
      { cwd: root, env, timeout: 8000 },
    );
    let output = "";
    child.stdout.on("data", (chunk) => (output += chunk));
    child.stderr.on("data", (chunk) => (output += chunk));
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, output }));
  });

it("starts a fresh prototype server without asking Vite to open a browser", async () => {
  const env = silentPreviewEnv();
  const listener = http.createServer();
  await new Promise((resolve) => listener.listen(0, "127.0.0.1", resolve));
  const port = listener.address().port;
  await new Promise((resolve) => listener.close(resolve));
  const result = await launch(port, env);
  assert.equal(result.code, 0, result.output);
  const args = readFileSync(env.PREVIEW_VITE_ARGS, "utf8").split("\n");
  assert.ok(args.includes(String(port)));
  assert.ok(
    !args.some((arg) => /^--open(?:=|$)/.test(arg)),
    "unexpected Vite --open",
  );
});

it("reuses only the current checkout and preserves services from other worktrees", async () => {
  const env = silentPreviewEnv();
  let checkout = createHash("sha256").update(root).digest("hex");
  const server = http.createServer((_request, response) => {
    response.setHeader("Content-Type", "application/json");
    response.end(JSON.stringify({ prototype: "agent-hub-preview", checkout }));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  try {
    const own = await launch(port, env);
    assert.equal(own.code, 0, own.output);
    assert.ok(own.output.includes("复用已有原型服务"));
    assert.ok(own.output.includes(`:${port}/docs/prototypes/preview/`));
    checkout = "different-worktree";
    const other = await launch(port, env);
    assert.equal(other.code, 1, other.output);
    assert.ok(other.output.includes("其他工作树"));
    assert.ok(server.listening);
    assert.equal((await launch(port, env)).code, 1);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

it("exports standalone HTML within the document preview limit without opening the browser", () => {
  const address = execFileSync(
    "bash",
    ["./prototype.sh", "remote-machines", "--no-open"],
    {
      cwd: root,
      env: silentPreviewEnv(),
      encoding: "utf8",
      timeout: 30000,
      stdio: ["ignore", "pipe", "pipe"],
    },
  ).trim();
  const html = readFileSync(new URL(address));
  assert.ok(html.length <= 10 * 1024 * 1024);
  assert.match(html.toString(), /<script type="module">/);
  assert.doesNotMatch(html.toString(), /<script[^>]+src="\.\/bundle\.js"/);
}, 35000);

it("compiles the catalog stylesheet with the shared theme", async () => {
  const brand = readFileSync(new URL("src/styles/brand.css", rootUrl), "utf8");
  const catalog = readFileSync(
    new URL("docs/prototypes/catalog.css", rootUrl),
    "utf8",
  );
  const result = await postcss([
    tailwindcss({
      content: [
        { raw: '<html class="dark"><body></body></html>', extension: "html" },
      ],
      darkMode: "class",
    }),
  ]).process(brand + "\n" + catalog, { from: undefined });
  assert.ok(result.css.includes("--color-bg:"));
  assert.ok(result.css.includes(".dark"));
  assert.ok(!result.css.includes("@tailwind base"));
});

it.each([
  ["file", undefined],
  [
    "AgentHub",
    "http://grant.agent-hub.localhost:4321/docs/prototypes/index.html",
  ],
])(
  "links the %s catalog to directly readable prototype files",
  (_, address) => {
    const index = new URL("docs/prototypes/index.html", rootUrl);
    const catalog = JSON.parse(
      readFileSync(new URL("./catalog.json", index), "utf8"),
    );
    const { window } = new JSDOM(readFileSync(index, "utf8"), {
      url: address ?? index.href,
      runScripts: "outside-only",
    });
    try {
      window.matchMedia = () => ({ matches: false });
      const { document } = window;
      assert.equal(
        document.querySelectorAll("script[src], link[rel=stylesheet]").length,
        0,
      );
      window.eval(document.querySelector("script").textContent);
      assert.equal(
        document.querySelectorAll("#entries article").length,
        catalog.length,
      );
      for (const entry of catalog.filter(
        ({ path, branch }) => path && !branch,
      )) {
        const link = document.querySelector(
          `a[aria-label="打开${entry.title}原型"]`,
        );
        const filename = `./dist/${entry.id}/index.html`;
        const expected = new URL(filename, window.location.href);
        expected.search = new URLSearchParams(entry.previewQuery).toString();
        assert.equal(link?.href, expected.href, entry.id);
      }
      const search = document.querySelector("#search");
      search.value = catalog[0].title;
      search.dispatchEvent(new window.Event("input"));
      assert.equal(document.querySelectorAll("#entries article").length, 1);
    } finally {
      window.close();
    }
  },
);
