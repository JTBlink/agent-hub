import { createRequire } from "node:module";
import assert from "node:assert/strict";
const { chromium } = createRequire(import.meta.url)("playwright-core");
const origin =
  process.env.AGENT_HUB_BROWSER_TEST_ORIGIN ?? "http://127.0.0.1:1420";
const browser = await chromium.launch({ executablePath: process.env.CHROME });
const p = await browser.newPage({ viewport: { width: 1300, height: 840 } });
p.setDefaultTimeout(9000);
const errors = [];
p.on("pageerror", (e) => errors.push(e.message));
try {
  await p.addInitScript(() =>
    localStorage.setItem("agent-hub:agent-sidebar-width", "300"),
  );
  await p.goto(
    origin +
      "/tests/browser/product-preview.html?view=worktree&workspace-chat=panes",
  );
  const toggle = p.getByRole("button", { name: "Agent 侧栏", exact: true });
  await toggle.waitFor();
  await p.evaluate(() => {
    const bridge = window.__TAURI_INTERNALS__,
      invoke = bridge.invoke;
    const core = {
      session: "hc:sidebar",
      workspace_id: "hc:space/demo",
      pane_id: "hc:side",
      terminal_id: "hc:side-client",
    };
    window.launches = 0;
    bridge.invoke = async (command, args, options) => {
      if (command === "agent_launch_settings")
        return {
          document: {
            schema_version: 1,
            default_agent: "codex",
            instructions: {},
          },
          revision: "qa",
          defaults: { codex: "codex" },
        };
      if (command === "herdr_inventory")
        return { installed: true, core_installed: true, sessions: [] };
      if (command === "terminal_create" && args.launch?.sidebar_agent) {
        window.launches++;
        window.sidebarPath = args.worktreePath;
        return {
          ...(await invoke(command, args, options)),
          core_terminal: core,
        };
      }
      if (
        command === "herdr_lookup_pane" &&
        args.target.session === core.session
      )
        return {
          version: "herdr-core",
          pane: {
            ...core,
            cwd: window.sidebarPath,
            agent: "codex",
            agent_status: "idle",
            agent_session: { kind: "id", value: "standalone" },
          },
        };
      if (command === "herdr_action" && args.action === "continue_prompt")
        window.sent = args.target;
      return invoke(command, args, options);
    };
  });
  await toggle.click();
  const side = p
    .locator("aside")
    .filter({ has: p.getByRole("tablist", { name: "Agent", exact: true }) });
  const tab = (name) => side.getByRole("tab", { name, exact: true });
  await tab("Agent").click();
  await tab("聊天").click();
  const field = side.getByRole("textbox", { name: "消息", exact: true });
  await p.evaluate(async () =>
    (await import("/src/lib/textScale.ts")).applyTextSize("xlarge"),
  );
  await field.fill("sidebar draft");
  await tab("终端").click();
  await side.locator(".xterm:visible").waitFor();
  await tab("聊天").click();
  await tab("指令").click();
  await tab("Agent").click();
  await field.waitFor();
  assert.equal(await field.inputValue(), "sidebar draft");
  assert(
    await side.evaluate(
      (el) => el.clientWidth <= 300 && el.scrollWidth <= el.clientWidth,
    ),
  );
  assert(
    await side
      .locator(".at-compose")
      .evaluate((el) => el.scrollWidth <= el.clientWidth),
  );

  await field.press("Enter");
  await p.waitForFunction(() => window.sent);
  assert.equal(await p.evaluate(() => window.sent.session), "hc:sidebar");
  assert.equal(await p.evaluate(() => window.launches), 1);
  assert.deepEqual(errors, []);
  console.log("Sidebar chat passed");
} catch (e) {
  console.error(errors, (await p.locator("body").innerText()).slice(-450));
  throw e;
} finally {
  await browser.close();
}
