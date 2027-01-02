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
const modes = p.getByRole("tablist", { name: "会话视图", exact: true });
const mode = (name) => modes.getByRole("tab", { name, exact: true });
const tab = (name) =>
  p
    .locator(".terminal-tab-strip:visible")
    .getByRole("tab", { name, exact: true });
const field = p.getByRole("textbox", { name: "消息", exact: true });
try {
  await p.goto(
    origin +
      "/tests/browser/product-preview.html?view=worktree&workspace-chat=panes",
  );
  await mode("聊天").waitFor();
  await p.locator(".xterm:visible").first().waitFor();
  await p.evaluate(() => {
    window.originalTerminal = document.querySelector(
      "[data-terminal-pane]:not([hidden]) .xterm",
    );
    const bridge = window.__TAURI_INTERNALS__,
      invoke = bridge.invoke;
    window.calls = [];
    bridge.invoke = async (command, args) => {
      if (
        [
          "terminal_create",
          "herdr_terminal_create",
          "terminal_close",
          "herdr_start_agent",
          "agent_team_continue",
          "herdr_action",
        ].includes(command)
      )
        window.calls.push({ command, args });
      if (command === "herdr_action" && args.action === "continue_prompt") {
        await new Promise((resolve, reject) => {
          window.releaseSend = (failed = false) => {
            delete window.releaseSend;
            if (failed) reject(new Error("Receipt unavailable"));
            else resolve();
          };
        });
      }
      return invoke(command, args);
    };
  });
  await mode("聊天").click();
  await p.getByText("Original Bot question", { exact: true }).waitFor();
  await p.getByText("Bot reply", { exact: true }).waitFor();
  await p.getByText("Terminal question", { exact: true }).waitFor();
  assert.equal(await p.locator(".xterm:visible").count(), 0);
  await field.fill("Bot draft");
  await mode("终端").click();
  await p.locator(".xterm:visible").first().waitFor();
  assert(await p.evaluate(() => window.originalTerminal.isConnected));
  await mode("聊天").click();
  await field.waitFor();
  assert.equal(await field.inputValue(), "Bot draft");
  await field.press("Enter");
  await p.getByText("Bot draft", { exact: true }).waitFor();
  await p.waitForFunction(() =>
    window.calls.some((c) => c.command === "agent_team_continue"),
  );
  await tab("Claude").click();
  await mode("聊天").click();
  await field.waitFor();
  await p.getByText("Terminal reply", { exact: true }).waitFor();
  assert.equal(await p.getByText("Original Bot question").count(), 0);
  await p.setViewportSize({ width: 900, height: 630 });
  await field.fill("CLI draft");
  await tab("Shell").click();
  await modes.waitFor({ state: "hidden" });
  await tab("Claude").click();
  await field.waitFor();
  assert.equal(await field.inputValue(), "CLI draft");
  await mode("终端").click();
  await mode("终端").press("ArrowLeft");
  await field.waitFor();
  assert.equal(await field.inputValue(), "CLI draft");
  await field.press("Enter");
  await p.waitForFunction(() => !!window.releaseSend);
  await mode("终端").click();
  await mode("聊天").click();
  const restored = p.locator(".at-compose textarea");
  await restored.waitFor();
  assert.equal(await restored.inputValue(), "CLI draft");
  assert(await restored.evaluate((input) => !!input.closest("[inert]")));
  await p.evaluate(() => window.releaseSend());
  await p.getByText("Continued here", { exact: true }).waitFor();
  assert.equal(await field.inputValue(), "");
  await field.fill("Unconfirmed draft");
  await field.press("Enter");
  await p.waitForFunction(() => !!window.releaseSend);
  await mode("终端").click();
  await p.evaluate(() => window.releaseSend(true));
  await mode("聊天").click();
  await p.locator(".at-compose [role=alert]").waitFor();
  assert.equal(await field.inputValue(), "Unconfirmed draft");
  await field.fill("Do not send to another session");
  await p.evaluate(() => {
    const bridge = window.__TAURI_INTERNALS__;
    const invoke = bridge.invoke;
    bridge.invoke = async (command, args) =>
      command === "terminal_chat_session"
        ? {
            live: true,
            sessionId: "replacement",
            turns: [],
            cursor: "replacement",
          }
        : invoke(command, args);
  });
  await field.press("Enter");
  await p.locator(".at-compose [role=alert]").waitFor();
  assert.equal(await field.inputValue(), "Do not send to another session");
  const calls = await p.evaluate(() => window.calls);
  assert.equal(
    calls.filter((c) => c.command === "agent_team_continue").length,
    1,
  );
  assert.deepEqual(
    calls
      .filter((c) => c.args?.action === "continue_prompt")
      .map((c) => c.args.target.pane_id),
    ["hc:t1", "hc:t1"],
  );
  assert(
    !calls.some((c) =>
      [
        "terminal_create",
        "herdr_terminal_create",
        "terminal_close",
        "herdr_start_agent",
      ].includes(c.command),
    ),
  );
  assert.deepEqual(errors, []);
  console.log("Workspace chat passed");
} catch (e) {
  console.error(errors, (await p.locator("body").innerText()).slice(0, 820));
  throw e;
} finally {
  await browser.close();
}
