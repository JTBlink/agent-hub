// Run with Vite, playwright-core and CHROME pointing at a Chromium executable.
// The preview uses synthetic IPC and never contacts a live Bot.
import { createRequire } from "node:module";
import assert from "node:assert/strict";
const { chromium } = createRequire(import.meta.url)("playwright-core");
const browser = await chromium.launch({ executablePath: process.env.CHROME });
const page = await browser.newPage({ viewport: { width: 1300, height: 820 } });
page.setDefaultTimeout(12000);
const origin =
  process.env.AGENT_HUB_BROWSER_TEST_ORIGIN ?? "http://127.0.0.1:1420";
const errors = [];
page.on("pageerror", (err) => errors.push(err.message));
const data = () =>
  page.evaluate(
    () => JSON.parse(sessionStorage.getItem("agent-team-fixture")).data,
  );
const click = (name) => page.getByRole("button", { name, exact: true }).click();
try {
  await page.goto(
    origin + "/tests/browser/product-preview.html?view=messages",
    { timeout: 30000 },
  );
  await page.locator(".bot-chats").waitFor();
  await page.evaluate(() => {
    const link = {
      projectId: "project-0",
      path: "~/projects/demo-web",
      memory: "",
    };
    const bot = (id, name) => ({
      id,
      name,
      links: [link],
      team: true,
      tool: "codex",
      role: "demo",
      memory: "",
      skills: [],
    });
    const room = {
      id: "group",
      name: "Project group",
      ids: ["coco", "review"],
      replyTo: "coco",
      seats: { coco: "one", review: "two" },
    };
    sessionStorage.setItem(
      "agent-team-fixture",
      JSON.stringify({
        revision: 1,
        data: {
          version: 1,
          team: "AutoTeam",
          people: [
            bot("coco", "Coco"),
            bot("review", "Reviewer"),
            bot("other", "Other"),
          ],
          threads: [
            {
              id: "chat",
              owner: "group",
              projectId: "project-0",
              title: "Review",
              created: 1,
              messages: [
                {
                  id: "first",
                  at: 1,
                  body: "决定：验证草稿。交给 Reviewer 执行。\n验收标准：切换后草稿完整",
                  deliveries: [],
                },
              ],
            },
          ],
          rooms: [room],
          runs: [],
        },
      }),
    );
  });
  await page.reload();
  await page.locator('.bot-open[title="Project group"]').click();
  await page.locator(".bot-group-bar").waitFor();
  const input = page.getByRole("textbox", { name: "消息", exact: true });
  await input.fill("draft for this group");
  await click("群成员 · Project group");
  await page.getByRole("dialog").getByRole("searchbox").fill("Reviewer");
  await page.getByRole("dialog").getByRole("searchbox").fill("");
  await page.keyboard.press("Escape");
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  assert.equal(await input.inputValue(), "draft for this group");
  await click("置顶 Project group");
  await page
    .locator(".bot-row[data-selected=true] .bot-pin[aria-pressed=true]")
    .waitFor();
  await page.setViewportSize({ width: 950, height: 700 });
  await page.evaluate(() => {
    document.documentElement.style.zoom = "1.2";
    document.documentElement.style.setProperty("--app-scale", "1.2");
  });
  assert(
    await page
      .locator(".bot-group-bar")
      .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
  );
  await click("转需求");
  const dialog = page.getByRole("dialog");
  await dialog.waitFor();
  assert.match(await dialog.getByLabel("需求描述").inputValue(), /验证草稿/);
  await click("创建需求");
  await click("查看需求");
  await dialog.getByRole("button", { name: "转任务", exact: true }).click();
  await dialog.getByLabel("任务名称").fill("Draft check");
  assert.equal((await data()).runs.length, 0);
  await click("确认派单");
  await page
    .locator(".bot-receipt")
    .filter({ hasText: "Draft check" })
    .waitFor();
  const saved = await data();
  assert.equal(saved.runs.length, 1);
  assert.equal(saved.requirements.length, 1);
  assert.equal(saved.runs[0].source.requirementId, saved.requirements[0].id);
  assert.notEqual(saved.runs[0].thread, "chat");
  assert.equal(
    saved.threads.find((th) => th.id === saved.runs[0].thread).owner,
    "review",
  );
  await page.reload();
  await page
    .locator(".bot-receipt")
    .filter({ hasText: "Draft check" })
    .waitFor();
  await click("查看任务");
  await page
    .locator(".at-main h2")
    .filter({ hasText: "Draft check" })
    .waitFor();
  assert.equal((await data()).runs.length, 1);
  await click("成员管理");
  await page.getByText("Other", { exact: true }).waitFor();
  assert.equal(await page.locator('.bot-open[title="Other"]').count(), 0);
  assert.deepEqual(errors, []);
  console.log("Group task and requirement checks passed");
} finally {
  await browser.close();
}
